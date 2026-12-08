-- =============================================================================
-- SledWerx migration 20: Parts Inventory (Observation #2)
--
-- Plan: docs/parts-inventory-plan.md (approved 2026-12-07, D1-D12).
--
-- * One garage-wide master inventory per owner (owner_id, like the task
--   library): parts, their part numbers (primary, alternates, OEM /
--   aftermarket / supersession links), compatibility (owned snowmobiles,
--   Year/Make/Model, universal), reusable storage locations, photos.
-- * Stock per part and location (no location = unassigned). The total is the
--   sum, never stored twice. Quantities have two decimals and are never
--   negative (D5).
-- * Every stock change is an append-only transaction (add, remove, transfer,
--   receive, install, return) written only by the functions below, which lock
--   the part first: stock and history never disagree, and concurrent requests
--   can't take stock below zero. Each request carries an idempotency key, so a
--   retried request never changes stock twice.
-- * Shopping list (D1): Need to Order / Ordered / Received / Cancelled,
--   partial receiving into stock (or installed immediately, no stock change),
--   links to a part, a board item and/or an issue.
-- * Issues: Parts Needed lines (sled records, sharing RLS like the issue).
--   Availability is calculated live from stock.
-- * Service records: entry part lines can link to a part (part_id). The new
--   save_maintenance_entry deducts linked lines marked "deduct" in the same
--   transaction as the record, under its existing idempotency key (D10).
--   Calls without inventory lines behave exactly as before.
-- * Deleting a service record can return its deducted parts; restoring it can
--   deduct them again. Never automatic; each deduction is returned at most
--   once and each return re-deducted at most once (D4).
-- * Costs (D3): adding stock is never an expense. Only service record part
--   lines count, as today (maintenance_entry_costs is unchanged).
-- * Owner only (D2): inventory tables are private to their owner. People a
--   snowmobile is shared with see an issue's Parts Needed lines (as part of
--   the issue) but never inventory.
-- * Recently Deleted: parts, part numbers, fits, photos, locations, shopping
--   items and Parts Needed lines use deleted_at (30 days), registered with the
--   Migration 8 cleanup so its registry stays complete. Deletion and
--   retention stay off; nothing is purged while they are off.
--
-- Additive only, except one replaced function (save_maintenance_entry, same
-- signature and grants; its previous body is restored by the rollback).
-- Existing tables, views, policies and data are unchanged; one nullable
-- column (maintenance_entry_parts.part_id) and two triggers (on
-- maintenance_entry_parts and sled_issues) are added.
-- Rollback: supabase/rollback/20261208090000_rollback.sql (manual only).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Helpers
-- -----------------------------------------------------------------------------

-- Part numbers match ignoring case, spaces and hyphens (D7). The same
-- expression is used inline by the generated columns below.
create function private.normalize_part_number(p_number text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(lower(regexp_replace(coalesce(p_number, ''), '[[:space:]-]+', '', 'g')), '');
$$;

-- One request that changes several rows of stock: a key per row, derived from
-- the request's key (retrying the request derives the same keys).
create function private.inventory_derived_key(p_key uuid, p_scope text, p_line integer)
returns uuid
language sql
immutable
parallel safe
set search_path = ''
as $$
  select md5(p_key::text || ':' || p_scope || ':' || p_line)::uuid;
$$;

-- Guard for owner tables (inventory): the owner is the signed-in user;
-- Recently Deleted (soft delete, 30-day restore); no editing while deleted.
-- Same rules as Migration 2's library guard, which is not changed.
create function private.tg_inventory_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.owner_id := v_uid;
    end if;
    new.deleted_at := null;
    new.deleted_by := null;
    return new;
  end if;

  if new.owner_id is distinct from old.owner_id then
    raise exception 'owner_id cannot be changed.' using errcode = '42501';
  end if;

  if new.deleted_at is distinct from old.deleted_at then
    if old.deleted_at is null then
      new.deleted_at := now();
      new.deleted_by := v_uid;
    elsif new.deleted_at is null then
      if old.deleted_at < now() - private.recovery_window() then
        raise exception 'This item is past the 30-day recovery period.' using errcode = '42501';
      end if;
      new.deleted_by := null;
    else
      new.deleted_at := old.deleted_at;
      new.deleted_by := old.deleted_by;
    end if;
  else
    new.deleted_by := old.deleted_by;
    if old.deleted_at is not null and v_uid is not null then
      raise exception 'Restore this item before editing it.' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------

create table public.parts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  manufacturer text check (char_length(manufacturer) <= 120),
  category text check (char_length(category) <= 80),
  condition text check (condition in ('new', 'used', 'rebuilt')),
  unit_price numeric(10, 2) check (unit_price >= 0),
  min_quantity numeric(10, 2) check (min_quantity >= 0),
  is_universal boolean not null default false,
  notes text check (char_length(notes) <= 4000),
  -- Idempotency for creating parts (Quick Add, Save & Add Another, import).
  client_request_id uuid,
  request_line integer not null default 0 check (request_line between 0 and 999),
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1
);

create unique index parts_client_request_uniq on public.parts (owner_id, client_request_id, request_line)
  where client_request_id is not null;
create index parts_owner_idx on public.parts (owner_id) where deleted_at is null;

create table public.part_numbers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  part_id uuid not null references public.parts (id) on delete cascade,
  number text not null check (char_length(btrim(number)) between 1 and 120),
  normalized text generated always as (nullif(lower(regexp_replace(number, '[[:space:]-]+', '', 'g')), '')) stored,
  kind text not null default 'alternate'
    check (kind in ('primary', 'alternate', 'oem', 'aftermarket', 'supersedes', 'superseded_by')),
  note text check (char_length(note) <= 500),
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  constraint part_numbers_normalized_check check (normalized is not null)
);

create unique index part_numbers_one_primary on public.part_numbers (part_id)
  where kind = 'primary' and deleted_at is null;
create unique index part_numbers_once_per_part on public.part_numbers (part_id, normalized)
  where deleted_at is null;
create index part_numbers_match_idx on public.part_numbers (owner_id, normalized) where deleted_at is null;

create table public.part_locations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  notes text check (char_length(notes) <= 2000),
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1
);

create unique index part_locations_name_uniq on public.part_locations (owner_id, lower(btrim(name)))
  where deleted_at is null;

-- Current stock: one row per part and location (null = unassigned). Rows
-- reaching zero are removed. Written only by the stock functions.
create table public.part_stock (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  part_id uuid not null references public.parts (id) on delete cascade,
  location_id uuid references public.part_locations (id) on delete cascade,
  quantity numeric(10, 2) not null check (quantity > 0),
  updated_at timestamptz not null default now(),
  constraint part_stock_part_location_uniq unique nulls not distinct (part_id, location_id)
);

create index part_stock_location_idx on public.part_stock (location_id);

create table public.part_transactions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  part_id uuid not null references public.parts (id) on delete cascade,
  -- add / receive / return: to_location. remove / install: from_location.
  -- transfer: both. A null location means unassigned.
  kind text not null check (kind in ('add', 'remove', 'transfer', 'receive', 'install', 'return')),
  quantity numeric(10, 2) not null check (quantity > 0),
  from_location_id uuid references public.part_locations (id) on delete set null,
  to_location_id uuid references public.part_locations (id) on delete set null,
  reason text check (reason in ('purchased', 'installed', 'sold', 'damaged', 'correction', 'other')),
  notes text check (char_length(notes) <= 2000),
  occurred_on date not null default current_date,
  entry_id uuid references public.maintenance_entries (id) on delete set null,
  entry_part_id uuid references public.maintenance_entry_parts (id) on delete set null,
  issue_id uuid references public.sled_issues (id) on delete set null,
  shopping_item_id uuid,
  -- A return reverses one install; an install can reverse one return
  -- (deducting again after a restore). Each at most once.
  reverses_id uuid references public.part_transactions (id) on delete set null,
  client_request_id uuid,
  request_line integer not null default 0 check (request_line between 0 and 999),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint part_transactions_reverses_once unique (reverses_id),
  constraint part_transactions_transfer_check check (
    kind <> 'transfer' or from_location_id is distinct from to_location_id
  )
);

create unique index part_transactions_client_request_uniq on public.part_transactions (owner_id, client_request_id, request_line)
  where client_request_id is not null;
-- A service record's part line is deducted at most once (re-deducting after a
-- return reverses that return instead).
create unique index part_transactions_entry_part_install_uniq on public.part_transactions (entry_part_id)
  where kind = 'install' and reverses_id is null and entry_part_id is not null;
create index part_transactions_part_idx on public.part_transactions (part_id, created_at desc);
create index part_transactions_entry_idx on public.part_transactions (entry_id) where entry_id is not null;
create index part_transactions_issue_idx on public.part_transactions (issue_id) where issue_id is not null;

-- Compatibility (D8): owned snowmobiles and manual Year/Make/Model records.
-- (fit_sled_id, not sled_id: these rows belong to the owner's private
-- inventory, so their audit history is keyed to the owner, not the sled.)
create table public.part_sled_fits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  part_id uuid not null references public.parts (id) on delete cascade,
  fit_sled_id uuid not null references public.sleds (id) on delete cascade,
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1
);

create unique index part_sled_fits_uniq on public.part_sled_fits (part_id, fit_sled_id) where deleted_at is null;
create index part_sled_fits_sled_idx on public.part_sled_fits (fit_sled_id);

create table public.part_vehicle_fits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  part_id uuid not null references public.parts (id) on delete cascade,
  year_from smallint check (year_from between 1950 and 2100),
  year_to smallint check (year_to between 1950 and 2100),
  make text not null check (char_length(btrim(make)) between 1 and 60),
  model text check (char_length(model) <= 80),
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  constraint part_vehicle_fits_years_check check (year_from is null or year_to is null or year_from <= year_to)
);

create index part_vehicle_fits_part_idx on public.part_vehicle_fits (part_id);

-- Photos of a part or a location (D11: at most 6 each), private bucket
-- part-photos at <owner id>/<uuid>.jpg|webp.
create table public.inventory_photos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  part_id uuid references public.parts (id) on delete cascade,
  location_id uuid references public.part_locations (id) on delete cascade,
  path text not null check (
    path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webp)$'
  ),
  position smallint not null default 0 check (position between 0 and 99),
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (path),
  constraint inventory_photos_subject_check check (num_nonnulls(part_id, location_id) = 1)
);

create index inventory_photos_part_idx on public.inventory_photos (part_id, position) where part_id is not null;
create index inventory_photos_location_idx on public.inventory_photos (location_id, position) where location_id is not null;

-- Shopping list (D1).
create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  part_id uuid references public.parts (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  part_number text check (char_length(part_number) <= 120),
  normalized_number text generated always as (nullif(lower(regexp_replace(coalesce(part_number, ''), '[[:space:]-]+', '', 'g')), '')) stored,
  quantity numeric(10, 2) not null check (quantity > 0),
  quantity_received numeric(10, 2) not null default 0 check (quantity_received >= 0),
  status text not null default 'need_to_order' check (status in ('need_to_order', 'ordered', 'received', 'cancelled')),
  notes text check (char_length(notes) <= 2000),
  plan_id uuid references public.maintenance_plans (id) on delete set null,
  issue_id uuid references public.sled_issues (id) on delete set null,
  ordered_on date,
  received_on date,
  -- Every receiving request (partial deliveries, into stock or installed):
  -- a retried request, even an older one, is never received twice.
  receive_keys uuid[] not null default '{}' check (cardinality(receive_keys) <= 500),
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  constraint shopping_items_received_check check (quantity_received <= quantity)
);

create index shopping_items_owner_idx on public.shopping_items (owner_id, status) where deleted_at is null;
create index shopping_items_part_idx on public.shopping_items (part_id) where part_id is not null;

alter table public.part_transactions
  add constraint part_transactions_shopping_item_id_fkey
  foreign key (shopping_item_id) references public.shopping_items (id) on delete set null;

-- Parts Needed on an issue (a sled record, like the issue's photos).
create table public.issue_parts_needed (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.sled_issues (id) on delete cascade,
  sled_id uuid not null references public.sleds (id) on delete cascade,
  part_id uuid references public.parts (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  part_number text check (char_length(part_number) <= 120),
  normalized_number text generated always as (nullif(lower(regexp_replace(coalesce(part_number, ''), '[[:space:]-]+', '', 'g')), '')) stored,
  quantity numeric(10, 2) not null default 1 check (quantity > 0),
  note text check (char_length(note) <= 500),
  position smallint not null default 0 check (position between 0 and 99),
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1
);

create index issue_parts_needed_issue_idx on public.issue_parts_needed (issue_id, position);

-- Service record part lines can link to an inventory part.
alter table public.maintenance_entry_parts
  add column part_id uuid references public.parts (id) on delete set null;
create index maintenance_entry_parts_part_idx on public.maintenance_entry_parts (part_id) where part_id is not null;

comment on table public.parts is
  'Parts Inventory (Migration 20): the owner''s garage-wide master inventory. Stock is in part_stock; history in part_transactions.';
comment on table public.part_stock is
  'Current stock per part and storage location (null = unassigned). Written only by the inventory functions; total = sum.';
comment on table public.part_transactions is
  'Append-only stock history. Written only by the inventory functions, in the same transaction as the stock change.';
comment on table public.shopping_items is
  'Shopping list: Need to Order / Ordered / Received / Cancelled, partial receiving, links to a part, board item or issue.';
comment on table public.issue_parts_needed is
  'Parts needed to fix an issue. Availability is calculated from stock (issue_parts_availability).';
comment on column public.maintenance_entry_parts.part_id is
  'The inventory part this line was taken from (optional). Deductions are in part_transactions.';

-- -----------------------------------------------------------------------------
-- 3. Checks on links between rows
-- -----------------------------------------------------------------------------

-- Child rows of a part or location: same owner as the parent; added only to
-- an active parent; at most 6 photos; owned snowmobiles only.
create function private.tg_inventory_child_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- Read as JSON: the four tables have different columns.
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_part_id uuid := (v_new ->> 'part_id')::uuid;
  v_location_id uuid := (v_new ->> 'location_id')::uuid;
  v_parent record;
  v_count integer;
begin
  if v_location_id is not null then
    select l.owner_id, l.deleted_at into v_parent from public.part_locations l where l.id = v_location_id;
  else
    select p.owner_id, p.deleted_at into v_parent from public.parts p where p.id = v_part_id;
  end if;
  if not found or v_parent.owner_id <> new.owner_id then
    raise exception 'Part or location not found.' using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' and (v_new -> 'part_id' is distinct from v_old -> 'part_id'
                           or v_new -> 'location_id' is distinct from v_old -> 'location_id'
                           or v_new -> 'path' is distinct from v_old -> 'path'
                           or v_new -> 'fit_sled_id' is distinct from v_old -> 'fit_sled_id') then
    raise exception 'This row cannot be moved to another part.' using errcode = '42501';
  end if;
  if (tg_op = 'INSERT' or (old.deleted_at is not null and new.deleted_at is null)) and v_parent.deleted_at is not null then
    raise exception 'Restore the part or location first.' using errcode = '42501';
  end if;

  if tg_table_name = 'inventory_photos' then
    if split_part(v_new ->> 'path', '/', 1) <> new.owner_id::text then
      raise exception 'That photo is not in your folder.' using errcode = '23514';
    end if;
    if new.deleted_at is null and (tg_op = 'INSERT' or old.deleted_at is not null) then
      perform pg_advisory_xact_lock(hashtextextended('sledwerx.inventory_photos:' || coalesce(v_part_id, v_location_id)::text, 0));
      select count(*) into v_count from public.inventory_photos x
      where x.deleted_at is null and x.id <> new.id
        and (x.part_id = v_part_id or x.location_id = v_location_id);
      if v_count >= 6 then
        raise exception 'A part or location can have at most 6 photos.' using errcode = '23514';
      end if;
    end if;
  elsif tg_table_name = 'part_sled_fits' and tg_op = 'INSERT' then
    if not exists (
      select 1 from public.sleds s
      where s.id = (v_new ->> 'fit_sled_id')::uuid and s.owner_id = new.owner_id and s.deleted_at is null
    ) then
      raise exception 'Only your own snowmobiles can be listed as compatible.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- A location that still holds stock can't be deleted (D6).
create function private.tg_part_locations_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if old.deleted_at is null and new.deleted_at is not null then
    select count(*) into v_count from public.part_stock s where s.location_id = new.id;
    if v_count > 0 then
      raise exception 'This location still holds stock of % part(s). Move or remove it first.', v_count
        using errcode = '23514', hint = 'location_has_stock';
    end if;
  end if;
  return new;
end;
$$;

-- Shopping items: the part and the linked board item / issue are the owner's.
create function private.tg_shopping_items_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.part_id is not null and (tg_op = 'INSERT' or new.part_id is distinct from old.part_id)
     and not exists (select 1 from public.parts p where p.id = new.part_id and p.owner_id = new.owner_id) then
    raise exception 'Part not found.' using errcode = '23503';
  end if;
  if new.plan_id is not null and (tg_op = 'INSERT' or new.plan_id is distinct from old.plan_id)
     and not exists (select 1 from public.maintenance_plans m join public.sleds s on s.id = m.sled_id
                     where m.id = new.plan_id and s.owner_id = new.owner_id) then
    raise exception 'That maintenance task is not on one of your snowmobiles.' using errcode = '42501';
  end if;
  if new.issue_id is not null and (tg_op = 'INSERT' or new.issue_id is distinct from old.issue_id)
     and not exists (select 1 from public.sled_issues i join public.sleds s on s.id = i.sled_id
                     where i.id = new.issue_id and s.owner_id = new.owner_id) then
    raise exception 'That issue is not on one of your snowmobiles.' using errcode = '42501';
  end if;
  if new.status = 'received' and new.received_on is null then
    new.received_on := current_date;
  end if;
  if new.status = 'ordered' and new.ordered_on is null then
    new.ordered_on := current_date;
  end if;
  return new;
end;
$$;

-- Parts Needed: belongs to its issue's sled; added by whoever may edit the
-- issue; a linked part must be the sled owner's.
create function private.tg_issue_parts_needed_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_issue record;
begin
  if tg_op = 'UPDATE' and new.issue_id is distinct from old.issue_id then
    raise exception 'A part line cannot be moved to another issue.' using errcode = '42501';
  end if;
  select i.sled_id, i.created_by, i.deleted_at, s.owner_id into v_issue
  from public.sled_issues i join public.sleds s on s.id = i.sled_id
  where i.id = new.issue_id;
  if not found then
    raise exception 'Issue not found.' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' then
    new.sled_id := v_issue.sled_id;
    if auth.uid() is not null and not private.can_modify_sled_record(v_issue.sled_id, v_issue.created_by) then
      raise exception 'You do not have permission to change this issue.' using errcode = '42501';
    end if;
    if v_issue.deleted_at is not null then
      raise exception 'Restore this issue before changing it.' using errcode = '42501';
    end if;
  end if;
  if new.part_id is not null and (tg_op = 'INSERT' or new.part_id is distinct from old.part_id)
     and not exists (select 1 from public.parts p where p.id = new.part_id and p.owner_id = v_issue.owner_id) then
    raise exception 'Part not found.' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- Issue deleted/restored: its Parts Needed lines follow (same timestamp).
create function private.tg_sled_issues_parts_cascade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    update public.issue_parts_needed set deleted_at = new.deleted_at
      where issue_id = new.id and deleted_at is null;
  elsif old.deleted_at is not null and new.deleted_at is null then
    update public.issue_parts_needed set deleted_at = null
      where issue_id = new.id and deleted_at = old.deleted_at;
  end if;
  return null;
end;
$$;

-- Service record part lines: a linked part must belong to the sled's owner,
-- and only the owner links one (inventory is private).
create function private.tg_entry_parts_inventory_link()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if new.part_id is not null and (tg_op = 'INSERT' or new.part_id is distinct from old.part_id) then
    select s.owner_id into v_owner from public.sleds s where s.id = new.sled_id;
    if auth.uid() is not null and auth.uid() is distinct from v_owner then
      raise exception 'Only the owner can use parts from inventory.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.parts p where p.id = new.part_id and p.owner_id = v_owner) then
      raise exception 'Part not found.' using errcode = '23503';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function
  private.normalize_part_number(text),
  private.inventory_derived_key(uuid, text, integer),
  private.tg_inventory_guard(),
  private.tg_inventory_child_check(),
  private.tg_part_locations_check(),
  private.tg_shopping_items_check(),
  private.tg_issue_parts_needed_check(),
  private.tg_sled_issues_parts_cascade(),
  private.tg_entry_parts_inventory_link()
from public, anon, authenticated;
grant execute on function private.normalize_part_number(text), private.inventory_derived_key(uuid, text, integer)
to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Triggers (same-timing triggers run in name order)
-- -----------------------------------------------------------------------------
create trigger guard before insert or update on public.parts
  for each row execute function private.tg_inventory_guard();
create trigger guard before insert or update on public.part_numbers
  for each row execute function private.tg_inventory_guard();
create trigger guard before insert or update on public.part_locations
  for each row execute function private.tg_inventory_guard();
create trigger guard before insert or update on public.part_sled_fits
  for each row execute function private.tg_inventory_guard();
create trigger guard before insert or update on public.part_vehicle_fits
  for each row execute function private.tg_inventory_guard();
create trigger guard before insert or update on public.inventory_photos
  for each row execute function private.tg_inventory_guard();
create trigger guard before insert or update on public.shopping_items
  for each row execute function private.tg_inventory_guard();

-- "links" runs after "guard" (owner_id is set first).
create trigger links before insert or update on public.part_numbers
  for each row execute function private.tg_inventory_child_check();
create trigger links before insert or update on public.part_sled_fits
  for each row execute function private.tg_inventory_child_check();
create trigger links before insert or update on public.part_vehicle_fits
  for each row execute function private.tg_inventory_child_check();
create trigger links before insert or update on public.inventory_photos
  for each row execute function private.tg_inventory_child_check();
create trigger links before update on public.part_locations
  for each row execute function private.tg_part_locations_check();
create trigger links before insert or update on public.shopping_items
  for each row execute function private.tg_shopping_items_check();

-- Parts Needed: the sled record pattern ("derive" sets sled_id before "guard").
create trigger derive before insert or update on public.issue_parts_needed
  for each row execute function private.tg_issue_parts_needed_check();
create trigger guard before insert or update on public.issue_parts_needed
  for each row execute function private.tg_sled_record_guard();
create trigger cascade_parts_needed after update on public.sled_issues
  for each row execute function private.tg_sled_issues_parts_cascade();

create trigger inventory_link before insert or update on public.maintenance_entry_parts
  for each row execute function private.tg_entry_parts_inventory_link();

create trigger stamp before insert or update on public.parts
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.part_numbers
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.part_locations
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.part_sled_fits
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.part_vehicle_fits
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.inventory_photos
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.shopping_items
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.issue_parts_needed
  for each row execute function private.tg_stamp();

-- Audit: inventory rows are keyed to their owner ('garage': only the owner
-- reads them); Parts Needed lines to their sled, like the issue.
create trigger audit after insert or update on public.parts
  for each row execute function private.tg_audit('garage');
create trigger audit after insert or update on public.part_numbers
  for each row execute function private.tg_audit('garage');
create trigger audit after insert or update on public.part_locations
  for each row execute function private.tg_audit('garage');
create trigger audit after insert or update on public.part_sled_fits
  for each row execute function private.tg_audit('garage');
create trigger audit after insert or update on public.part_vehicle_fits
  for each row execute function private.tg_audit('garage');
create trigger audit after insert or update on public.inventory_photos
  for each row execute function private.tg_audit('garage');
create trigger audit after insert or update on public.shopping_items
  for each row execute function private.tg_audit('garage');
create trigger audit after insert or update on public.issue_parts_needed
  for each row execute function private.tg_audit('maintenance');

-- -----------------------------------------------------------------------------
-- 5. Privileges and Row Level Security (never delete: Recently Deleted)
-- -----------------------------------------------------------------------------
revoke all on public.parts, public.part_numbers, public.part_locations, public.part_stock, public.part_transactions,
  public.part_sled_fits, public.part_vehicle_fits, public.inventory_photos, public.shopping_items,
  public.issue_parts_needed
from anon, authenticated;
grant select, insert, update on public.parts, public.part_numbers, public.part_locations, public.part_sled_fits,
  public.part_vehicle_fits, public.inventory_photos, public.shopping_items, public.issue_parts_needed
to authenticated;
-- Stock and its history change only through the functions below.
grant select on public.part_stock, public.part_transactions to authenticated;

alter table public.parts enable row level security;
alter table public.part_numbers enable row level security;
alter table public.part_locations enable row level security;
alter table public.part_stock enable row level security;
alter table public.part_transactions enable row level security;
alter table public.part_sled_fits enable row level security;
alter table public.part_vehicle_fits enable row level security;
alter table public.inventory_photos enable row level security;
alter table public.shopping_items enable row level security;
alter table public.issue_parts_needed enable row level security;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['parts', 'part_numbers', 'part_locations', 'part_sled_fits', 'part_vehicle_fits',
                                 'inventory_photos', 'shopping_items'] loop
    execute format('create policy "Owners can view their inventory" on public.%I for select to authenticated
                    using (owner_id = (select auth.uid()))', v_table);
    execute format('create policy "Owners can add to their inventory" on public.%I for insert to authenticated
                    with check (owner_id = (select auth.uid()))', v_table);
    execute format('create policy "Owners can edit their inventory" on public.%I for update to authenticated
                    using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', v_table);
  end loop;
end;
$$;

create policy "Owners can view their stock"
  on public.part_stock for select to authenticated using (owner_id = (select auth.uid()));
create policy "Owners can view their stock history"
  on public.part_transactions for select to authenticated using (owner_id = (select auth.uid()));

create policy "Sled users can view parts needed"
  on public.issue_parts_needed for select to authenticated
  using (private.has_sled_permission(sled_id, 'view')
         and (deleted_at is null or private.has_sled_permission(sled_id, 'restore_records')));
create policy "Owners, editors and mechanics can add parts needed"
  on public.issue_parts_needed for insert to authenticated
  with check (private.has_sled_permission(sled_id, 'add_records'));
create policy "Permitted users can edit parts needed"
  on public.issue_parts_needed for update to authenticated
  using (private.can_modify_sled_record(sled_id, created_by))
  with check (private.can_modify_sled_record(sled_id, created_by));

-- -----------------------------------------------------------------------------
-- 6. Views (security_invoker: the caller's RLS applies)
-- -----------------------------------------------------------------------------

-- Parts with their total stock and stock status: out (nothing on hand), low
-- (a minimum is set and stock is at or below it), ok.
create view public.part_inventory
with (security_invoker = true)
as
select
  p.id,
  p.owner_id,
  p.name,
  p.manufacturer,
  p.category,
  p.condition,
  p.unit_price,
  p.min_quantity,
  p.is_universal,
  p.notes,
  p.deleted_at,
  p.version,
  p.created_at,
  p.updated_at,
  coalesce(s.on_hand, 0) as on_hand,
  case
    when coalesce(s.on_hand, 0) = 0 then 'out'
    when p.min_quantity is not null and coalesce(s.on_hand, 0) <= p.min_quantity then 'low'
    else 'ok'
  end as stock_status,
  (select n.number from public.part_numbers n
   where n.part_id = p.id and n.kind = 'primary' and n.deleted_at is null) as primary_number
from public.parts p
left join lateral (
  select sum(st.quantity) as on_hand from public.part_stock st where st.part_id = p.id
) s on true;

revoke all on public.part_inventory from anon, authenticated;
grant select on public.part_inventory to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Stock changes (private; called by the public functions below)
-- -----------------------------------------------------------------------------

-- The caller's active part, locked so stock changes on it are serialized.
create function private.inventory_lock_part(p_part_id uuid)
returns public.parts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_part public.parts;
begin
  if auth.uid() is null then
    raise exception 'Sign in to change inventory.' using errcode = '42501';
  end if;
  select * into v_part from public.parts p
  where p.id = p_part_id and p.owner_id = auth.uid()
  for update;
  if not found then
    raise exception 'Part not found.' using errcode = 'P0002';
  end if;
  if v_part.deleted_at is not null then
    raise exception 'Restore this part before changing its stock.' using errcode = '42501';
  end if;
  return v_part;
end;
$$;

-- A location the caller may put stock in (null = unassigned).
create function private.inventory_check_location(p_location_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_location_id is null then
    return;
  end if;
  -- Locked until the end of the transaction: a concurrent delete of the
  -- location waits for this stock change and is then refused (it holds
  -- stock), and a stock change waiting for a delete finds it deleted.
  perform 1 from public.part_locations l
  where l.id = p_location_id and l.owner_id = auth.uid() and l.deleted_at is null
  for share;
  if not found then
    raise exception 'Storage location not found.' using errcode = 'P0002';
  end if;
end;
$$;

-- Changes the stock of a (locked) part at one location. Never below zero.
create function private.inventory_change(p_part_id uuid, p_location_id uuid, p_delta numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_have numeric;
  v_where text;
begin
  if p_delta > 0 then
    insert into public.part_stock (owner_id, part_id, location_id, quantity)
    values (auth.uid(), p_part_id, p_location_id, p_delta)
    on conflict (part_id, location_id)
      do update set quantity = public.part_stock.quantity + excluded.quantity, updated_at = now();
  elsif p_delta < 0 then
    select s.quantity into v_have from public.part_stock s
    where s.part_id = p_part_id and s.location_id is not distinct from p_location_id
    for update;
    if coalesce(v_have, 0) < -p_delta then
      v_where := coalesce((select l.name from public.part_locations l where l.id = p_location_id), 'Unassigned');
      raise exception 'Not enough stock: % on hand at %.', trim_scale(coalesce(v_have, 0)), v_where
        using errcode = '23514', hint = 'insufficient_stock';
    end if;
    if v_have = -p_delta then
      delete from public.part_stock s where s.part_id = p_part_id and s.location_id is not distinct from p_location_id;
    else
      update public.part_stock s set quantity = s.quantity + p_delta, updated_at = now()
      where s.part_id = p_part_id and s.location_id is not distinct from p_location_id;
    end if;
  end if;
end;
$$;

-- The quantity of a stock request: positive, two decimals at most.
create function private.inventory_check_quantity(p_quantity numeric)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_quantity is null or p_quantity <= 0 or p_quantity > 99999999.99 or p_quantity <> round(p_quantity, 2) then
    raise exception 'Enter a quantity greater than 0, with at most two decimals.' using errcode = '22023';
  end if;
end;
$$;

-- Deducts one part line used on a service record or for an issue (install).
create function private.inventory_install(
  p_part_id uuid, p_location_id uuid, p_quantity numeric, p_occurred_on date,
  p_entry_id uuid, p_entry_part_id uuid, p_issue_id uuid, p_key uuid, p_line integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- The service record (and its part line) or issue is on the caller's own snowmobile.
  if p_entry_id is not null and not exists (
    select 1 from public.maintenance_entries e join public.sleds s on s.id = e.sled_id
    where e.id = p_entry_id and s.owner_id = auth.uid()
      and (p_entry_part_id is null or exists (select 1 from public.maintenance_entry_parts ep
                                              where ep.id = p_entry_part_id and ep.entry_id = e.id))
  ) then
    raise exception 'Service record not found.' using errcode = 'P0002';
  end if;
  if p_entry_id is null and p_entry_part_id is not null then
    raise exception 'A part line needs its service record.' using errcode = '22023';
  end if;
  if p_issue_id is not null and not exists (
    select 1 from public.sled_issues i join public.sleds s on s.id = i.sled_id
    where i.id = p_issue_id and s.owner_id = auth.uid()
  ) then
    raise exception 'Issue not found.' using errcode = 'P0002';
  end if;
  perform private.inventory_check_quantity(p_quantity);
  perform private.inventory_lock_part(p_part_id);
  perform private.inventory_change(p_part_id, p_location_id, -p_quantity);
  insert into public.part_transactions (
    owner_id, part_id, kind, quantity, from_location_id, reason, occurred_on,
    entry_id, entry_part_id, issue_id, client_request_id, request_line
  ) values (
    auth.uid(), p_part_id, 'install', p_quantity, p_location_id, 'installed', coalesce(p_occurred_on, current_date),
    p_entry_id, p_entry_part_id, p_issue_id, p_key, coalesce(p_line, 0)
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function
  private.inventory_lock_part(uuid),
  private.inventory_check_location(uuid),
  private.inventory_change(uuid, uuid, numeric),
  private.inventory_check_quantity(numeric),
  private.inventory_install(uuid, uuid, numeric, date, uuid, uuid, uuid, uuid, integer)
from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 8. Public functions: stock actions
-- -----------------------------------------------------------------------------

-- Add Stock / Remove Stock with an optional reason and notes. p_key makes a
-- retried request a no-op that returns the first result.
create function public.adjust_part_stock(
  p_key uuid,
  p_part_id uuid,
  p_change text,
  p_quantity numeric,
  p_location_id uuid default null,
  p_reason text default null,
  p_notes text default null,
  p_occurred_on date default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_existing uuid;
  v_id uuid;
begin
  if p_key is null then
    raise exception 'An idempotency key is required.' using errcode = '22023';
  end if;
  if p_change not in ('add', 'remove') then
    raise exception 'p_change must be add or remove.' using errcode = '22023';
  end if;
  if p_occurred_on > current_date + 1 then
    raise exception 'The date cannot be in the future.' using errcode = '22023';
  end if;
  perform private.inventory_lock_part(p_part_id);
  select t.id into v_existing from public.part_transactions t
  where t.owner_id = auth.uid() and t.client_request_id = p_key and t.request_line = 0;
  if found then
    return jsonb_build_object('transaction_id', v_existing, 'duplicate', true);
  end if;
  perform private.inventory_check_quantity(p_quantity);
  if p_change = 'add' then
    perform private.inventory_check_location(p_location_id);
  end if;
  perform private.inventory_change(p_part_id, p_location_id, case when p_change = 'add' then p_quantity else -p_quantity end);
  insert into public.part_transactions (
    owner_id, part_id, kind, quantity, from_location_id, to_location_id, reason, notes, occurred_on, client_request_id
  ) values (
    auth.uid(), p_part_id, p_change, p_quantity,
    case when p_change = 'remove' then p_location_id end,
    case when p_change = 'add' then p_location_id end,
    p_reason, nullif(btrim(p_notes), ''), coalesce(p_occurred_on, current_date), p_key
  )
  returning id into v_id;
  return jsonb_build_object('transaction_id', v_id, 'duplicate', false);
end;
$$;

-- Transfer Location: moves stock; the total never changes.
create function public.transfer_part_stock(
  p_key uuid,
  p_part_id uuid,
  p_quantity numeric,
  p_from_location_id uuid,
  p_to_location_id uuid,
  p_notes text default null,
  p_occurred_on date default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_existing uuid;
  v_id uuid;
begin
  if p_key is null then
    raise exception 'An idempotency key is required.' using errcode = '22023';
  end if;
  if p_from_location_id is not distinct from p_to_location_id then
    raise exception 'Choose a different location to move it to.' using errcode = '22023';
  end if;
  if p_occurred_on > current_date + 1 then
    raise exception 'The date cannot be in the future.' using errcode = '22023';
  end if;
  perform private.inventory_lock_part(p_part_id);
  select t.id into v_existing from public.part_transactions t
  where t.owner_id = auth.uid() and t.client_request_id = p_key and t.request_line = 0;
  if found then
    return jsonb_build_object('transaction_id', v_existing, 'duplicate', true);
  end if;
  perform private.inventory_check_quantity(p_quantity);
  perform private.inventory_check_location(p_to_location_id);
  perform private.inventory_change(p_part_id, p_from_location_id, -p_quantity);
  perform private.inventory_change(p_part_id, p_to_location_id, p_quantity);
  insert into public.part_transactions (
    owner_id, part_id, kind, quantity, from_location_id, to_location_id, notes, occurred_on, client_request_id
  ) values (
    auth.uid(), p_part_id, 'transfer', p_quantity, p_from_location_id, p_to_location_id,
    nullif(btrim(p_notes), ''), coalesce(p_occurred_on, current_date), p_key
  )
  returning id into v_id;
  return jsonb_build_object('transaction_id', v_id, 'duplicate', false);
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Saving a part (Quick Add, Detailed Entry, Save & Add Another, edits)
--
-- p_part:  {"id"?, "version"?, "name", "manufacturer", "category", "condition",
--           "unit_price", "min_quantity", "is_universal", "notes"}
--          Without an id a part is created (p_key makes a retry return it).
-- p_numbers: [{"number", "kind", "note"}] (null keeps the numbers unchanged)
-- p_sled_ids: owned snowmobiles it fits (null keeps them unchanged)
-- p_vehicle_fits: [{"year_from", "year_to", "make", "model"}] (null keeps them)
-- p_initial: new parts only: [{"location_id", "quantity"}]
-- Duplicate part numbers are warned about by the app (find_part_matches);
-- they are never merged or refused here, except twice on the same part.
-- -----------------------------------------------------------------------------
create function public.save_part(
  p_key uuid,
  p_part jsonb,
  p_numbers jsonb default null,
  p_sled_ids uuid[] default null,
  p_vehicle_fits jsonb default null,
  p_initial jsonb default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p_part ->> 'id', '')::uuid;
  v_existing uuid;
  v_row record;
  v_line integer := 0;
begin
  if v_uid is null then
    raise exception 'Sign in to save parts.' using errcode = '42501';
  end if;
  if p_part is null or jsonb_typeof(p_part) <> 'object' then
    raise exception 'p_part must be an object.' using errcode = '22023';
  end if;
  if p_numbers is not null and (jsonb_typeof(p_numbers) <> 'array' or jsonb_array_length(p_numbers) > 50) then
    raise exception 'A part can have at most 50 part numbers.' using errcode = '22023';
  end if;
  if p_vehicle_fits is not null and (jsonb_typeof(p_vehicle_fits) <> 'array' or jsonb_array_length(p_vehicle_fits) > 50) then
    raise exception 'A part can have at most 50 Year/Make/Model records.' using errcode = '22023';
  end if;
  if cardinality(p_sled_ids) > 100 then
    raise exception 'Too many snowmobiles.' using errcode = '22023';
  end if;
  if p_initial is not null and (jsonb_typeof(p_initial) <> 'array' or jsonb_array_length(p_initial) > 50) then
    raise exception 'p_initial must be an array of at most 50 locations.' using errcode = '22023';
  end if;
  if p_numbers is not null and (select count(*) from jsonb_array_elements(p_numbers) n where n ->> 'kind' = 'primary') > 1 then
    raise exception 'A part has one primary part number.' using errcode = '22023';
  end if;

  if v_id is null then
    if p_key is null then
      raise exception 'An idempotency key is required.' using errcode = '22023';
    end if;
    select p.id into v_existing from public.parts p
    where p.owner_id = v_uid and p.client_request_id = p_key and p.request_line = 0;
    if found then
      return jsonb_build_object('part_id', v_existing, 'duplicate', true);
    end if;
    insert into public.parts (name, manufacturer, category, condition, unit_price, min_quantity, is_universal, notes,
                              client_request_id)
    values (btrim(p_part ->> 'name'), nullif(btrim(p_part ->> 'manufacturer'), ''), nullif(btrim(p_part ->> 'category'), ''),
            nullif(p_part ->> 'condition', ''), (nullif(p_part ->> 'unit_price', ''))::numeric,
            (nullif(p_part ->> 'min_quantity', ''))::numeric, coalesce((p_part ->> 'is_universal')::boolean, false),
            nullif(btrim(p_part ->> 'notes'), ''), p_key)
    returning id into v_id;
  else
    update public.parts p set
      name = btrim(p_part ->> 'name'),
      manufacturer = nullif(btrim(p_part ->> 'manufacturer'), ''),
      category = nullif(btrim(p_part ->> 'category'), ''),
      condition = nullif(p_part ->> 'condition', ''),
      unit_price = (nullif(p_part ->> 'unit_price', ''))::numeric,
      min_quantity = (nullif(p_part ->> 'min_quantity', ''))::numeric,
      is_universal = coalesce((p_part ->> 'is_universal')::boolean, false),
      notes = nullif(btrim(p_part ->> 'notes'), ''),
      version = (p_part ->> 'version')::integer
    where p.id = v_id;
    if not found then
      raise exception 'Part not found.' using errcode = 'P0002';
    end if;
  end if;

  if p_numbers is not null then
    -- Remove numbers no longer listed (same text and kind = kept), then add new ones.
    update public.part_numbers n set deleted_at = now()
    where n.part_id = v_id and n.deleted_at is null
      and not exists (select 1 from jsonb_array_elements(p_numbers) x
                      where btrim(x ->> 'number') = n.number and coalesce(x ->> 'kind', 'alternate') = n.kind
                        and nullif(btrim(x ->> 'note'), '') is not distinct from n.note);
    insert into public.part_numbers (part_id, number, kind, note)
    select v_id, btrim(x ->> 'number'), coalesce(x ->> 'kind', 'alternate'), nullif(btrim(x ->> 'note'), '')
    from jsonb_array_elements(p_numbers) x
    where not exists (select 1 from public.part_numbers n
                      where n.part_id = v_id and n.deleted_at is null and n.number = btrim(x ->> 'number')
                        and n.kind = coalesce(x ->> 'kind', 'alternate')
                        and n.note is not distinct from nullif(btrim(x ->> 'note'), ''));
  end if;

  if p_sled_ids is not null then
    update public.part_sled_fits f set deleted_at = now()
    where f.part_id = v_id and f.deleted_at is null and not (f.fit_sled_id = any (p_sled_ids));
    insert into public.part_sled_fits (part_id, fit_sled_id)
    select v_id, s from (select distinct unnest(p_sled_ids) as s) x
    where not exists (select 1 from public.part_sled_fits f where f.part_id = v_id and f.fit_sled_id = x.s and f.deleted_at is null);
  end if;

  if p_vehicle_fits is not null then
    update public.part_vehicle_fits f set deleted_at = now()
    where f.part_id = v_id and f.deleted_at is null
      and not exists (select 1 from jsonb_array_elements(p_vehicle_fits) x
                      where (nullif(x ->> 'year_from', ''))::smallint is not distinct from f.year_from
                        and (nullif(x ->> 'year_to', ''))::smallint is not distinct from f.year_to
                        and btrim(x ->> 'make') = f.make
                        and nullif(btrim(x ->> 'model'), '') is not distinct from f.model);
    insert into public.part_vehicle_fits (part_id, year_from, year_to, make, model)
    select distinct v_id, (nullif(x ->> 'year_from', ''))::smallint, (nullif(x ->> 'year_to', ''))::smallint,
           btrim(x ->> 'make'), nullif(btrim(x ->> 'model'), '')
    from jsonb_array_elements(p_vehicle_fits) x
    where not exists (select 1 from public.part_vehicle_fits f
                      where f.part_id = v_id and f.deleted_at is null
                        and (nullif(x ->> 'year_from', ''))::smallint is not distinct from f.year_from
                        and (nullif(x ->> 'year_to', ''))::smallint is not distinct from f.year_to
                        and btrim(x ->> 'make') = f.make
                        and nullif(btrim(x ->> 'model'), '') is not distinct from f.model);
  end if;

  if p_initial is not null and nullif(p_part ->> 'id', '') is null then
    for v_row in
      select (nullif(x ->> 'location_id', ''))::uuid as location_id, (x ->> 'quantity')::numeric as quantity
      from jsonb_array_elements(p_initial) x
    loop
      continue when coalesce(v_row.quantity, 0) = 0;
      v_line := v_line + 1;
      perform public.adjust_part_stock(
        private.inventory_derived_key(p_key, 'initial', v_line), v_id, 'add', v_row.quantity, v_row.location_id,
        null, 'Initial quantity', current_date);
    end loop;
  end if;

  return jsonb_build_object('part_id', v_id, 'duplicate', false,
                            'version', (select p.version from public.parts p where p.id = v_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- 10. Matching and availability (security invoker: only the caller's own
--     inventory is visible)
-- -----------------------------------------------------------------------------

-- Parts whose numbers match any of p_numbers (ignoring case, spaces and
-- hyphens), with the matching number as entered and the stock on hand.
create function public.find_part_matches(p_numbers text[])
returns table (
  query text,
  part_id uuid,
  part_name text,
  matched_number text,
  matched_kind text,
  on_hand numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select q.query, p.id, p.name, n.number, n.kind,
         coalesce((select sum(s.quantity) from public.part_stock s where s.part_id = p.id), 0)
  from unnest(p_numbers[1:100]) as q(query)
  join public.part_numbers n
    on n.normalized = private.normalize_part_number(q.query) and n.deleted_at is null
  join public.parts p on p.id = n.part_id and p.deleted_at is null
  order by q.query, p.name, p.id;
$$;

-- Availability of an issue's Parts Needed lines: the matching parts (linked
-- part, or the same part number in any form) with their stock by location,
-- and sufficient / partial / out. Always current; never stored.
create function public.issue_parts_availability(p_issue_id uuid)
returns table (
  needed_id uuid,
  quantity numeric,
  on_hand numeric,
  status text,
  matches jsonb
)
language sql
stable
security invoker
set search_path = ''
as $$
  with needed as (
    select n.* from public.issue_parts_needed n
    where n.issue_id = p_issue_id and n.deleted_at is null
  ),
  matched as (
    select distinct n.id as needed_id, p.id as part_id, p.name
    from needed n
    join public.parts p on p.deleted_at is null
      and (p.id = n.part_id
           or (n.normalized_number is not null and exists (
                 select 1 from public.part_numbers pn
                 where pn.part_id = p.id and pn.deleted_at is null and pn.normalized = n.normalized_number)))
  ),
  stock as (
    select m.needed_id, m.part_id, m.name,
           coalesce(sum(s.quantity), 0) as on_hand,
           coalesce(jsonb_agg(jsonb_build_object('location_id', s.location_id,
                                                 'location', coalesce(l.name, 'Unassigned'),
                                                 'quantity', s.quantity) order by l.name nulls first)
                    filter (where s.id is not null), '[]'::jsonb) as locations
    from matched m
    left join public.part_stock s on s.part_id = m.part_id
    left join public.part_locations l on l.id = s.location_id
    group by m.needed_id, m.part_id, m.name
  )
  select n.id, n.quantity,
         coalesce(sum(st.on_hand), 0),
         case
           when coalesce(sum(st.on_hand), 0) >= n.quantity then 'sufficient'
           when coalesce(sum(st.on_hand), 0) > 0 then 'partial'
           else 'out'
         end,
         coalesce(jsonb_agg(jsonb_build_object('part_id', st.part_id, 'name', st.name, 'on_hand', st.on_hand,
                                               'locations', st.locations) order by st.name)
                  filter (where st.part_id is not null), '[]'::jsonb)
  from needed n
  left join stock st on st.needed_id = n.id
  group by n.id, n.quantity, n.position
  order by n.position, n.id;
$$;

-- -----------------------------------------------------------------------------
-- 11. Shopping list receiving
--
-- p_mode 'stock': add the received quantity to inventory (the item's part,
--   or p_part_id, e.g. a part just created with save_part) at p_location_id.
-- p_mode 'installed': record the quantity as received without adding stock
--   (installed immediately).
-- Partial quantities: the item stays Ordered until everything is received.
-- A retried request (same p_key) is not received twice.
-- -----------------------------------------------------------------------------
create function public.receive_shopping_item(
  p_key uuid,
  p_item_id uuid,
  p_version integer,
  p_quantity numeric,
  p_mode text,
  p_part_id uuid default null,
  p_location_id uuid default null,
  p_occurred_on date default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_item public.shopping_items;
  v_part_id uuid;
  v_tx uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to receive parts.' using errcode = '42501';
  end if;
  if p_key is null then
    raise exception 'An idempotency key is required.' using errcode = '22023';
  end if;
  if p_mode not in ('stock', 'installed') then
    raise exception 'p_mode must be stock or installed.' using errcode = '22023';
  end if;
  select * into v_item from public.shopping_items i
  where i.id = p_item_id and i.owner_id = auth.uid()
  for update;
  if not found then
    raise exception 'Shopping list item not found.' using errcode = 'P0002';
  end if;
  if p_key = any (v_item.receive_keys) then
    return jsonb_build_object('item_id', v_item.id, 'status', v_item.status, 'quantity_received', v_item.quantity_received,
                              'duplicate', true);
  end if;
  if v_item.deleted_at is not null then
    raise exception 'Restore this item before receiving it.' using errcode = '42501';
  end if;
  if v_item.version <> p_version then
    raise exception 'This record was changed elsewhere. Reload it and try again.'
      using errcode = 'PT409', hint = 'version_conflict';
  end if;
  if v_item.status not in ('need_to_order', 'ordered') then
    raise exception 'Only items that are still to be ordered or on order can be received.' using errcode = '23514';
  end if;
  perform private.inventory_check_quantity(p_quantity);
  if v_item.quantity_received + p_quantity > v_item.quantity then
    raise exception 'That is more than the % still expected.', trim_scale(v_item.quantity - v_item.quantity_received)
      using errcode = '23514';
  end if;

  v_part_id := coalesce(p_part_id, v_item.part_id);
  if p_mode = 'stock' then
    if v_part_id is null then
      raise exception 'Choose the part to add the stock to, or create one.' using errcode = '22023';
    end if;
    perform private.inventory_lock_part(v_part_id);
    perform private.inventory_check_location(p_location_id);
    perform private.inventory_change(v_part_id, p_location_id, p_quantity);
    insert into public.part_transactions (
      owner_id, part_id, kind, quantity, to_location_id, reason, occurred_on, shopping_item_id, client_request_id
    ) values (
      auth.uid(), v_part_id, 'receive', p_quantity, p_location_id, 'purchased', coalesce(p_occurred_on, current_date),
      v_item.id, p_key
    )
    returning id into v_tx;
  end if;

  update public.shopping_items i set
    quantity_received = i.quantity_received + p_quantity,
    status = case when i.quantity_received + p_quantity >= i.quantity then 'received' else 'ordered' end,
    received_on = case when i.quantity_received + p_quantity >= i.quantity then coalesce(p_occurred_on, current_date) end,
    part_id = coalesce(i.part_id, v_part_id),
    receive_keys = array_append(i.receive_keys, p_key)
  where i.id = v_item.id
  returning * into v_item;

  return jsonb_build_object('item_id', v_item.id, 'status', v_item.status, 'quantity_received', v_item.quantity_received,
                            'transaction_id', v_tx, 'duplicate', false);
end;
$$;

-- -----------------------------------------------------------------------------
-- 12. Service records: delete with an optional return of deducted parts, and
--     restore with an optional deduction again (D4). Stock never changes
--     automatically.
-- -----------------------------------------------------------------------------

-- Returns every deduction of a service record that hasn't been returned yet
-- (each at most once: part_transactions_reverses_once). Owner only.
create function private.inventory_return_entry(p_entry_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry record;
  v_tx record;
  v_to uuid;
  v_count integer := 0;
begin
  -- The record is locked: returns and deductions of one record never run at
  -- the same time, and each sees the other's committed result.
  select e.deleted_at, s.owner_id into v_entry
  from public.maintenance_entries e join public.sleds s on s.id = e.sled_id
  where e.id = p_entry_id
  for update of e;
  if not found or v_entry.owner_id is distinct from auth.uid() then
    raise exception 'Only the owner can return parts to inventory.' using errcode = '42501';
  end if;
  if v_entry.deleted_at is null then
    raise exception 'Parts are returned only when their service record is deleted.' using errcode = '55000';
  end if;
  for v_tx in
    select t.* from public.part_transactions t
    where t.entry_id = p_entry_id and t.kind = 'install' and t.owner_id = auth.uid()
      and not exists (select 1 from public.part_transactions r where r.reverses_id = t.id)
    order by t.created_at, t.id
  loop
    perform private.inventory_lock_part(v_tx.part_id);
    -- Back to where it came from, or Unassigned if that location is deleted.
    v_to := null;
    select l.id into v_to from public.part_locations l
    where l.id = v_tx.from_location_id and l.deleted_at is null
    for share;
    perform private.inventory_change(v_tx.part_id, v_to, v_tx.quantity);
    insert into public.part_transactions (
      owner_id, part_id, kind, quantity, to_location_id, reason, notes, entry_id, entry_part_id, reverses_id
    ) values (
      auth.uid(), v_tx.part_id, 'return', v_tx.quantity, v_to, 'correction', 'Service record deleted',
      p_entry_id, v_tx.entry_part_id, v_tx.id
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Deducts again every return of a restored service record (each at most once).
create function private.inventory_rededuct_entry(p_entry_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry record;
  v_tx record;
  v_count integer := 0;
begin
  select e.deleted_at, s.owner_id into v_entry
  from public.maintenance_entries e join public.sleds s on s.id = e.sled_id
  where e.id = p_entry_id
  for update of e;
  if not found or v_entry.owner_id is distinct from auth.uid() then
    raise exception 'Only the owner can deduct parts from inventory.' using errcode = '42501';
  end if;
  if v_entry.deleted_at is not null then
    raise exception 'Restore the service record before deducting its parts again.' using errcode = '55000';
  end if;
  for v_tx in
    select t.* from public.part_transactions t
    where t.entry_id = p_entry_id and t.kind = 'return' and t.owner_id = auth.uid()
      and not exists (select 1 from public.part_transactions r where r.reverses_id = t.id)
    order by t.created_at, t.id
  loop
    perform private.inventory_lock_part(v_tx.part_id);
    perform private.inventory_change(v_tx.part_id, v_tx.to_location_id, -v_tx.quantity);
    insert into public.part_transactions (
      owner_id, part_id, kind, quantity, from_location_id, reason, notes, entry_id, entry_part_id, reverses_id
    ) values (
      auth.uid(), v_tx.part_id, 'install', v_tx.quantity, v_tx.to_location_id, 'installed', 'Service record restored',
      p_entry_id, v_tx.entry_part_id, v_tx.id
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.inventory_return_entry(uuid), private.inventory_rededuct_entry(uuid)
from public, anon, authenticated;

-- Delete a service record (Recently Deleted, as before). p_return_parts:
-- also return the parts it deducted. A retry is harmless: an already deleted
-- record stays deleted and no deduction is returned twice.
create function public.delete_service_record(p_entry_id uuid, p_version integer, p_return_parts boolean default false)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_entry record;
  v_returned integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Sign in to delete service records.' using errcode = '42501';
  end if;
  -- Locked: a simultaneous delete or restore of the same record waits, then
  -- sees this one's result (a repeated request changes nothing).
  select e.id, e.deleted_at into v_entry from public.maintenance_entries e where e.id = p_entry_id for update;
  if not found then
    raise exception 'Service record not found.' using errcode = 'P0002';
  end if;
  if v_entry.deleted_at is null then
    update public.maintenance_entries e set deleted_at = now(), version = p_version where e.id = p_entry_id;
    if not found then
      raise exception 'You do not have permission to delete this service record.' using errcode = '42501';
    end if;
  end if;
  if coalesce(p_return_parts, false) then
    v_returned := private.inventory_return_entry(p_entry_id);
  end if;
  return jsonb_build_object('entry_id', p_entry_id, 'returned', v_returned);
end;
$$;

-- Restore a service record from Recently Deleted. p_deduct_again: deduct the
-- parts that were returned when it was deleted (refused, changing nothing, if
-- there isn't enough stock any more).
create function public.restore_service_record(p_entry_id uuid, p_deduct_again boolean default false)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_entry record;
  v_deducted integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Sign in to restore service records.' using errcode = '42501';
  end if;
  select e.id, e.deleted_at, e.version into v_entry from public.maintenance_entries e where e.id = p_entry_id for update;
  if not found then
    raise exception 'Service record not found.' using errcode = 'P0002';
  end if;
  if v_entry.deleted_at is not null then
    update public.maintenance_entries e set deleted_at = null, version = v_entry.version where e.id = p_entry_id;
    if not found then
      raise exception 'You do not have permission to restore this service record.' using errcode = '42501';
    end if;
  end if;
  if coalesce(p_deduct_again, false) then
    v_deducted := private.inventory_rededuct_entry(p_entry_id);
  end if;
  return jsonb_build_object('entry_id', p_entry_id, 'deducted', v_deducted);
end;
$$;

-- -----------------------------------------------------------------------------
-- 13. Resolving an issue and deducting the parts actually used (after the
--     app's confirmation). p_lines: [{"part_id", "location_id", "quantity"}].
--     A retried request (same p_key) changes nothing.
-- -----------------------------------------------------------------------------
create function public.resolve_issue_with_parts(
  p_key uuid,
  p_issue_id uuid,
  p_version integer,
  p_resolved_on date,
  p_resolution_notes text default null,
  p_resolved_entry_id uuid default null,
  p_lines jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_lines jsonb := coalesce(p_lines, '[]'::jsonb);
  v_line record;
  v_status text;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Sign in to resolve issues.' using errcode = '42501';
  end if;
  if p_key is null then
    raise exception 'An idempotency key is required.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) > 100 then
    raise exception 'p_lines must be an array of at most 100 parts.' using errcode = '22023';
  end if;
  if exists (select 1 from public.part_transactions t where t.owner_id = auth.uid() and t.client_request_id = p_key) then
    return jsonb_build_object('issue_id', p_issue_id, 'duplicate', true);
  end if;
  -- Parts used on a linked service record are deducted by that record (when
  -- it was saved); deducting them here too would count them twice.
  if p_resolved_entry_id is not null and jsonb_array_length(v_lines) > 0 then
    raise exception 'The linked service record deducts its own parts. Resolve with the record, or deduct parts here without linking one.'
      using errcode = '22023';
  end if;
  -- Only an open issue is resolved (and deducted for); locked, so two
  -- resolves of the same issue can't both deduct.
  select i.status into v_status from public.sled_issues i where i.id = p_issue_id for update;
  if not found then
    raise exception 'Issue not found.' using errcode = 'P0002';
  end if;
  if v_status <> 'open' then
    raise exception 'This issue is already resolved.' using errcode = '55000';
  end if;

  update public.sled_issues i set
    status = 'resolved', resolved_on = p_resolved_on, resolution_notes = nullif(btrim(p_resolution_notes), ''),
    resolved_entry_id = p_resolved_entry_id, version = p_version
  where i.id = p_issue_id;
  if not found then
    raise exception 'Issue not found.' using errcode = 'P0002';
  end if;

  for v_line in
    select (x ->> 'part_id')::uuid as part_id, (nullif(x ->> 'location_id', ''))::uuid as location_id,
           (x ->> 'quantity')::numeric as quantity, ord
    from jsonb_array_elements(v_lines) with ordinality as e(x, ord)
  loop
    perform private.inventory_install(v_line.part_id, v_line.location_id, v_line.quantity, p_resolved_on,
                                      null, null, p_issue_id, p_key, v_line.ord::integer);
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('issue_id', p_issue_id, 'deducted', v_count, 'duplicate', false);
end;
$$;

-- -----------------------------------------------------------------------------
-- 14. CSV import (D9): all or nothing, at most 500 rows. Each row either adds
--     stock to an existing part ("part_id") or creates a part (with its
--     primary number). Locations are matched by name (ignoring case) and
--     created if missing. A retried import (same p_key) changes nothing.
--     Rows: [{"part_id"?, "name", "part_number", "manufacturer", "category",
--             "condition", "unit_price", "min_quantity", "quantity",
--             "location", "notes"}]
-- -----------------------------------------------------------------------------
create function public.import_parts(p_key uuid, p_rows jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row record;
  v_part_id uuid;
  v_location_id uuid;
  v_created integer := 0;
  v_stocked integer := 0;
  v_locations integer := 0;
begin
  if v_uid is null then
    raise exception 'Sign in to import parts.' using errcode = '42501';
  end if;
  if p_key is null then
    raise exception 'An idempotency key is required.' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 500 then
    raise exception 'An import has 1 to 500 rows.' using errcode = '22023';
  end if;
  -- Rows are keyed p_key + row number (parts) and a key derived from it (stock).
  if exists (select 1 from public.parts p where p.owner_id = v_uid and p.client_request_id = p_key)
     or exists (select 1 from public.part_transactions t
                where t.owner_id = v_uid
                  and t.client_request_id in (select private.inventory_derived_key(p_key, 'import', g)
                                              from generate_series(1, jsonb_array_length(p_rows)) g)) then
    return jsonb_build_object('duplicate', true);
  end if;

  for v_row in select x, ord::integer as ord from jsonb_array_elements(p_rows) with ordinality as e(x, ord) loop
    v_location_id := null;
    if nullif(btrim(v_row.x ->> 'location'), '') is not null then
      select l.id into v_location_id from public.part_locations l
      where l.owner_id = v_uid and l.deleted_at is null and lower(btrim(l.name)) = lower(btrim(v_row.x ->> 'location'));
      if not found then
        insert into public.part_locations (name) values (btrim(v_row.x ->> 'location')) returning id into v_location_id;
        v_locations := v_locations + 1;
      end if;
    end if;

    v_part_id := nullif(v_row.x ->> 'part_id', '')::uuid;
    if v_part_id is null then
      insert into public.parts (name, manufacturer, category, condition, unit_price, min_quantity, notes,
                                client_request_id, request_line)
      values (btrim(v_row.x ->> 'name'), nullif(btrim(v_row.x ->> 'manufacturer'), ''), nullif(btrim(v_row.x ->> 'category'), ''),
              nullif(lower(btrim(v_row.x ->> 'condition')), ''), (nullif(btrim(v_row.x ->> 'unit_price'), ''))::numeric,
              (nullif(btrim(v_row.x ->> 'min_quantity'), ''))::numeric, nullif(btrim(v_row.x ->> 'notes'), ''),
              p_key, v_row.ord)
      returning id into v_part_id;
      if nullif(btrim(v_row.x ->> 'part_number'), '') is not null then
        insert into public.part_numbers (part_id, number, kind) values (v_part_id, btrim(v_row.x ->> 'part_number'), 'primary');
      end if;
      v_created := v_created + 1;
    end if;

    if (nullif(btrim(v_row.x ->> 'quantity'), ''))::numeric <> 0 then
      perform public.adjust_part_stock(private.inventory_derived_key(p_key, 'import', v_row.ord), v_part_id, 'add',
                                       (v_row.x ->> 'quantity')::numeric, v_location_id, 'purchased', 'CSV import', current_date);
      v_stocked := v_stocked + 1;
    end if;
  end loop;

  return jsonb_build_object('created', v_created, 'stocked', v_stocked, 'locations_created', v_locations, 'duplicate', false);
end;
$$;

-- -----------------------------------------------------------------------------
-- 15. save_maintenance_entry: part lines may now come from inventory.
--     A part line may carry "part_id" (an inventory part), and with
--     "deduct": true also "location_id" (null = unassigned): that quantity is
--     deducted in the same transaction as the record, under the record's
--     idempotency key, so a retried completion never deducts twice. Without
--     these keys everything is exactly as in Migration 4 (same checks,
--     idempotency and SECURITY INVOKER).
-- -----------------------------------------------------------------------------
create or replace function public.save_maintenance_entry(
  p_idempotency_key uuid,
  p_sled_id uuid,
  p_performed_on date,
  p_title text,
  p_done_by text default null,
  p_notes text default null,
  p_labor_cost numeric default null,
  p_other_cost numeric default null,
  p_completed boolean default true,
  p_reading jsonb default null,
  p_tasks jsonb default '[]'::jsonb,
  p_parts jsonb default '[]'::jsonb,
  p_category text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tasks jsonb := coalesce(p_tasks, '[]'::jsonb);
  v_parts jsonb := coalesce(p_parts, '[]'::jsonb);
  v_entry_id uuid;
  v_reading_id uuid;
  v_existing record;
  v_constraint text;
  v_part record;
  v_part_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to save maintenance.' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required.' using errcode = '22023';
  end if;
  if p_reading is not null and jsonb_typeof(p_reading) <> 'object' then
    raise exception 'p_reading must be an object.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_tasks) <> 'array' or jsonb_typeof(v_parts) <> 'array' then
    raise exception 'p_tasks and p_parts must be arrays.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_tasks) > 100 or jsonb_array_length(v_parts) > 100 then
    raise exception 'An entry can have at most 100 tasks and 100 parts.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_tasks) t
    where jsonb_typeof(t) <> 'object'
       or (coalesce(t ->> 'task_id', '') = '' and coalesce(btrim(t ->> 'task_name'), '') = '')
  ) then
    raise exception 'Each task needs a task_id or a task_name.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_parts) p where jsonb_typeof(p) <> 'object') then
    raise exception 'Each part must be an object.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_parts) p
             where coalesce((p ->> 'deduct')::boolean, false) and coalesce(p ->> 'part_id', '') = '') then
    raise exception 'Only parts from inventory can be deducted.' using errcode = '22023';
  end if;
  if not coalesce(p_completed, true) and exists (select 1 from jsonb_array_elements(v_parts) p
                                                 where coalesce((p ->> 'deduct')::boolean, false)) then
    raise exception 'Parts are deducted only for completed work.' using errcode = '22023';
  end if;

  -- Already saved by this user with this key: return it, save nothing.
  select e.id, e.sled_id, e.reading_id into v_existing
  from public.maintenance_entries e
  where e.created_by = v_uid and e.client_request_id = p_idempotency_key;
  if found then
    if v_existing.sled_id is distinct from p_sled_id then
      raise exception 'This idempotency key was already used for a different snowmobile.' using errcode = '22023';
    end if;
    return jsonb_build_object('entry_id', v_existing.id, 'reading_id', v_existing.reading_id, 'duplicate', true);
  end if;

  begin
    if p_reading is not null then
      insert into public.sled_readings (
        sled_id, read_on, odometer_mi, engine_hours, odometer_reset, hour_meter_reset, engine_event, note
      )
      select p_sled_id, coalesce(r.read_on, p_performed_on), r.odometer_mi, r.engine_hours,
             coalesce(r.odometer_reset, false), coalesce(r.hour_meter_reset, false), r.engine_event, r.note
      from jsonb_to_record(p_reading) as r(
        read_on date, odometer_mi numeric, engine_hours numeric, odometer_reset boolean,
        hour_meter_reset boolean, engine_event public.engine_event, note text
      )
      returning id into v_reading_id;
    end if;

    insert into public.maintenance_entries (
      sled_id, performed_on, title, category, done_by, notes, labor_cost, other_cost, completed,
      reading_id, client_request_id
    ) values (
      p_sled_id, p_performed_on, p_title, p_category, p_done_by, p_notes, p_labor_cost, p_other_cost,
      coalesce(p_completed, true), v_reading_id, p_idempotency_key
    )
    returning id into v_entry_id;

    insert into public.maintenance_entry_tasks (entry_id, task_id, task_name, done, note, position)
    select v_entry_id, t.task_id, nullif(btrim(t.task_name), ''), coalesce(t.done, true), t.note, (t.ord - 1)::integer
    from rows from (jsonb_to_recordset(v_tasks) as (task_id uuid, task_name text, done boolean, note text))
         with ordinality as t(task_id, task_name, done, note, ord);

    -- One line at a time, so a deducted line is linked to its transaction.
    for v_part in
      select p.*, x.ord
      from jsonb_array_elements(v_parts) with ordinality as x(j, ord),
           jsonb_to_record(x.j) as p(
             name text, brand text, part_number text, supplier text, quantity numeric, unit_cost numeric, note text,
             part_id uuid, location_id uuid, deduct boolean
           )
      order by x.ord
    loop
      insert into public.maintenance_entry_parts (entry_id, name, brand, part_number, supplier, quantity, unit_cost, note, part_id)
      values (v_entry_id, v_part.name, v_part.brand, v_part.part_number, v_part.supplier, coalesce(v_part.quantity, 1),
              v_part.unit_cost, v_part.note, v_part.part_id)
      returning id into v_part_id;
      if coalesce(v_part.deduct, false) then
        perform private.inventory_install(v_part.part_id, v_part.location_id, coalesce(v_part.quantity, 1), p_performed_on,
                                          v_entry_id, v_part_id, null, null, 0);
      end if;
    end loop;
  exception
    when unique_violation then
      -- A simultaneous submission with the same key won the race: everything
      -- in this block (including the reading and any deduction) is undone;
      -- return the winner.
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'maintenance_entries_client_request_uniq' then
        select e.id, e.sled_id, e.reading_id into v_existing
        from public.maintenance_entries e
        where e.created_by = v_uid and e.client_request_id = p_idempotency_key;
        if found and v_existing.sled_id is not distinct from p_sled_id then
          return jsonb_build_object('entry_id', v_existing.id, 'reading_id', v_existing.reading_id, 'duplicate', true);
        end if;
      end if;
      raise;
  end;

  return jsonb_build_object('entry_id', v_entry_id, 'reading_id', v_reading_id, 'duplicate', false);
end;
$$;

-- -----------------------------------------------------------------------------
-- 16. Storage: private bucket part-photos, <owner id>/<uuid>.jpg|webp. Only
--     the owner reads, adds and removes files in their own folder.
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('part-photos', 'part-photos', false, 5242880, array['image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "SledWerx part photos: owners can view"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'part-photos'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webp)$'
    and split_part(name, '/', 1) = (select auth.uid())::text
  );
create policy "SledWerx part photos: owners can upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'part-photos'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webp)$'
    and split_part(name, '/', 1) = (select auth.uid())::text
  );
create policy "SledWerx part photos: owners can remove"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'part-photos'
    and split_part(name, '/', 1) = (select auth.uid())::text
  );

-- -----------------------------------------------------------------------------
-- 17. Migration 8 (cleanup) registries, so the registry stays complete
--     (deletion and retention stay off: nothing is purged). Children first.
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('private.cleanup_record_tables') is not null then
    insert into private.cleanup_record_tables (table_name, sort_order, expiry, result_key) values
      ('inventory_photos',   5, 'deleted_at', 'inventory_photos'),
      ('part_numbers',       6, 'deleted_at', 'part_numbers'),
      ('part_sled_fits',     7, 'deleted_at', 'part_sled_fits'),
      ('part_vehicle_fits',  8, 'deleted_at', 'part_vehicle_fits'),
      ('issue_parts_needed', 17, 'deleted_at', 'issue_parts_needed'),
      ('shopping_items',     18, 'deleted_at', 'shopping_items'),
      ('parts',              28, 'deleted_at', 'parts'),
      ('part_locations',     29, 'deleted_at', 'part_locations');
    insert into private.storage_cleanup_buckets (bucket_id, path_pattern) values
      ('part-photos',
       '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webp)$');
    insert into private.storage_reference_columns (bucket_id, table_name, column_name)
    values ('part-photos', 'inventory_photos', 'path');

    create trigger cleanup_count_deletes after delete on public.inventory_photos
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger cleanup_count_deletes after delete on public.part_numbers
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger cleanup_count_deletes after delete on public.part_sled_fits
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger cleanup_count_deletes after delete on public.part_vehicle_fits
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger cleanup_count_deletes after delete on public.issue_parts_needed
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger cleanup_count_deletes after delete on public.shopping_items
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger cleanup_count_deletes after delete on public.parts
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger cleanup_count_deletes after delete on public.part_locations
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger cleanup_count_deletes after delete on public.part_stock
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger cleanup_count_deletes after delete on public.part_transactions
      referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
    create trigger storage_claim_guard before insert or update of path on public.inventory_photos
      for each row execute function private.tg_storage_claim_guard('part-photos', 'path');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 18. Grants: signed-in users only (each function checks ownership itself).
-- -----------------------------------------------------------------------------
revoke all on function
  public.adjust_part_stock(uuid, uuid, text, numeric, uuid, text, text, date),
  public.transfer_part_stock(uuid, uuid, numeric, uuid, uuid, text, date),
  public.save_part(uuid, jsonb, jsonb, uuid[], jsonb, jsonb),
  public.find_part_matches(text[]),
  public.issue_parts_availability(uuid),
  public.receive_shopping_item(uuid, uuid, integer, numeric, text, uuid, uuid, date),
  public.delete_service_record(uuid, integer, boolean),
  public.restore_service_record(uuid, boolean),
  public.resolve_issue_with_parts(uuid, uuid, integer, date, text, uuid, jsonb),
  public.import_parts(uuid, jsonb)
from public, anon;
grant execute on function
  public.adjust_part_stock(uuid, uuid, text, numeric, uuid, text, text, date),
  public.transfer_part_stock(uuid, uuid, numeric, uuid, uuid, text, date),
  public.save_part(uuid, jsonb, jsonb, uuid[], jsonb, jsonb),
  public.find_part_matches(text[]),
  public.issue_parts_availability(uuid),
  public.receive_shopping_item(uuid, uuid, integer, numeric, text, uuid, uuid, date),
  public.delete_service_record(uuid, integer, boolean),
  public.restore_service_record(uuid, boolean),
  public.resolve_issue_with_parts(uuid, uuid, integer, date, text, uuid, jsonb),
  public.import_parts(uuid, jsonb)
to authenticated;
-- Called from the security invoker functions above. Each checks on its own
-- that the part, record and issue are the caller's; the lower-level stock
-- helpers (inventory_change, ...) are reachable only through them.
grant execute on function
  private.inventory_install(uuid, uuid, numeric, date, uuid, uuid, uuid, uuid, integer),
  private.inventory_return_entry(uuid),
  private.inventory_rededuct_entry(uuid)
to authenticated;
