-- =============================================================================
-- SledWerx migration 22: Trip Checklist
--
-- Plan: docs/trip-checklist-plan.md (decisions T1-T9).
--
-- * Checklists belong to their owner (owner_id, like the task library and
--   parts inventory): private, never shared, and independent of snowmobiles,
--   the Maintenance Board and Parts Inventory (no links to any of them).
-- * One table for both kinds: reusable templates and active checklists
--   (kind is fixed when the row is created). An active checklist can have a
--   trip name, destination and departure date, all optional; a template has
--   a name and no trip details.
-- * Categories are optional: an item with no category is listed on its own.
--   Deleting a category keeps its items (they lose the category) unless the
--   app deletes them first.
-- * Starting a checklist from a template, saving an active checklist as a
--   template and duplicating a template all copy the rows (copy_checklist),
--   unchecked. Nothing links a copy to its source afterwards except
--   source_template_id, which is informational, so changing or deleting one
--   never changes the other (T4).
-- * Each change saves immediately and other devices pick it up on refresh.
--   Checkbox, text and order changes are "last change wins" (no version
--   conflicts for something this small); version and updated_at follow the
--   usual tg_stamp rules.
-- * Deleting is permanent after a confirmation in the app (T3): no Recently
--   Deleted, no trip history and no audit log for checklists (T5). There are
--   no deleted_at columns, so the Migration 8 cleanup registry is unaffected.
--   Signed-in users still have no DELETE privilege on any table: deleting
--   goes through three owner-checked functions.
-- * Size limits protect the free database plan: 200 checklists per owner,
--   50 categories and 500 items per checklist.
--
-- Additive only: three new tables, their triggers, policies and five
-- functions. No existing table, view, function, policy or data changes.
-- Rollback: supabase/rollback/20261223090000_rollback.sql (manual only).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table public.checklists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('template', 'active')),
  -- A template's name, or an active checklist's optional trip name.
  name text check (char_length(btrim(name)) between 1 and 120),
  destination text check (char_length(btrim(destination)) between 1 and 120),
  departs_on date check (departs_on between date '2000-01-01' and date '2100-12-31'),
  hide_completed boolean not null default false,
  -- The template an active checklist was started from (shown as a label only).
  source_template_id uuid references public.checklists (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  constraint checklists_template_named check (kind = 'active' or name is not null),
  constraint checklists_template_no_trip
    check (kind = 'active' or (destination is null and departs_on is null and source_template_id is null))
);

create index checklists_owner_idx on public.checklists (owner_id, kind);
create index checklists_source_idx on public.checklists (source_template_id) where source_template_id is not null;

create table public.checklist_categories (
  id uuid primary key default gen_random_uuid(),
  checklist_id uuid not null references public.checklists (id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- Omitted on insert: placed after the checklist's last category.
  position integer not null check (position >= 0),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  constraint checklist_categories_checklist_uniq unique (checklist_id, id)
);

create index checklist_categories_checklist_idx on public.checklist_categories (checklist_id, position);

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  checklist_id uuid not null references public.checklists (id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid,
  label text not null check (char_length(btrim(label)) between 1 and 200),
  notes text check (char_length(btrim(notes)) between 1 and 1000),
  -- Omitted on insert: placed after the checklist's last item.
  position integer not null check (position >= 0),
  checked boolean not null default false,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  -- The category must be in the same checklist. Deleting it keeps the item.
  constraint checklist_items_category_fk foreign key (checklist_id, category_id)
    references public.checklist_categories (checklist_id, id) on delete set null (category_id)
);

create index checklist_items_checklist_idx on public.checklist_items (checklist_id, position);
create index checklist_items_category_idx on public.checklist_items (category_id) where category_id is not null;

-- -----------------------------------------------------------------------------
-- 2. Trigger functions
-- -----------------------------------------------------------------------------

-- Checklists: the owner is the signed-in user; owner and kind never change;
-- a checklist can only be "from" one of its owner's own templates;
-- at most 200 checklists per owner.
create function private.tg_checklist_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.owner_id := auth.uid();
    end if;
    if (select count(*) from public.checklists c where c.owner_id = new.owner_id) >= 200 then
      raise exception 'You have reached the limit of 200 checklists. Remove some you no longer need.'
        using errcode = '54000';
    end if;
  else
    if new.owner_id is distinct from old.owner_id then
      raise exception 'owner_id cannot be changed.' using errcode = '42501';
    end if;
    if new.kind is distinct from old.kind then
      raise exception 'A checklist cannot change between template and active.' using errcode = '42501';
    end if;
  end if;

  -- The "from" template must be one of the owner's own templates. This runs
  -- before the foreign key check, so someone else's template and one that does
  -- not exist get the same answer. (Clearing it, as deleting the template does,
  -- is always allowed.)
  if new.source_template_id is not null
     and (tg_op = 'INSERT' or new.source_template_id is distinct from old.source_template_id)
     and not exists (select 1 from public.checklists s
                     where s.id = new.source_template_id and s.owner_id = new.owner_id and s.kind = 'template') then
    raise exception 'Template not found.' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- Categories and items: they belong to the checklist's owner and stay in
-- their checklist; new rows go to the end; size limits; checked_at follows
-- checked.
create function private.tg_checklist_child_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid;
  v_count integer;
  v_next integer;
begin
  if tg_op = 'UPDATE' and new.checklist_id is distinct from old.checklist_id then
    raise exception 'An entry cannot move to another checklist.' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    -- Lock the checklist so the limits and positions hold under concurrent adds.
    select c.owner_id into v_owner from public.checklists c where c.id = new.checklist_id for update;
    if v_owner is null or (auth.uid() is not null and v_owner is distinct from auth.uid()) then
      raise exception 'Checklist not found.' using errcode = '23503';
    end if;
    new.owner_id := v_owner;

    if tg_table_name = 'checklist_categories' then
      select count(*), coalesce(max(k.position) + 1, 0) into v_count, v_next
      from public.checklist_categories k where k.checklist_id = new.checklist_id;
      if v_count >= 50 then
        raise exception 'A checklist can have up to 50 categories.' using errcode = '54000';
      end if;
    else
      select count(*), coalesce(max(i.position) + 1, 0) into v_count, v_next
      from public.checklist_items i where i.checklist_id = new.checklist_id;
      if v_count >= 500 then
        raise exception 'A checklist can have up to 500 items.' using errcode = '54000';
      end if;
    end if;
    new.position := coalesce(new.position, v_next);
  elsif new.owner_id is distinct from old.owner_id then
    raise exception 'owner_id cannot be changed.' using errcode = '42501';
  end if;

  if tg_table_name = 'checklist_items' then
    if not new.checked then
      new.checked_at := null;
    elsif tg_op = 'INSERT' or not old.checked then
      new.checked_at := now();
    else
      new.checked_at := old.checked_at;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.tg_checklist_guard(), private.tg_checklist_child_guard()
from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Triggers (same-timing triggers run in name order: guard, then stamp)
-- -----------------------------------------------------------------------------

create trigger guard before insert or update on public.checklists
  for each row execute function private.tg_checklist_guard();
create trigger guard before insert or update on public.checklist_categories
  for each row execute function private.tg_checklist_child_guard();
create trigger guard before insert or update on public.checklist_items
  for each row execute function private.tg_checklist_child_guard();

create trigger stamp before insert or update on public.checklists
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.checklist_categories
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.checklist_items
  for each row execute function private.tg_stamp();

-- -----------------------------------------------------------------------------
-- 4. Privileges and row level security: owner only
-- -----------------------------------------------------------------------------

-- No direct deletes (the project-wide rule): deleting goes through the
-- functions in section 5, which check the owner.
revoke all on public.checklists, public.checklist_categories, public.checklist_items from anon, authenticated;
grant select, insert, update on public.checklists, public.checklist_categories, public.checklist_items
to authenticated;

alter table public.checklists enable row level security;
alter table public.checklist_categories enable row level security;
alter table public.checklist_items enable row level security;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['checklists', 'checklist_categories', 'checklist_items'] loop
    execute format('create policy "Owners can view their checklists" on public.%I for select to authenticated
                    using (owner_id = (select auth.uid()))', v_table);
    execute format('create policy "Owners can add to their checklists" on public.%I for insert to authenticated
                    with check (owner_id = (select auth.uid()))', v_table);
    execute format('create policy "Owners can edit their checklists" on public.%I for update to authenticated
                    using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', v_table);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Functions (security invoker: the caller's RLS applies)
-- -----------------------------------------------------------------------------

-- Copy a checklist: start an active checklist from a template, save an
-- active checklist as a template, or duplicate either. Categories, items,
-- notes and order are copied; every box starts unchecked. The new checklist
-- uses p_new_id, chosen by the app, so a retried request returns the same
-- checklist instead of making a second copy.
create function public.copy_checklist(
  p_source_id uuid,
  p_new_id uuid,
  p_kind text,
  p_name text default null,
  p_destination text default null,
  p_departs_on date default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_source public.checklists;
  v_name text := nullif(btrim(p_name), '');
begin
  if p_new_id is null then
    raise exception 'A new checklist id is required.' using errcode = '22023';
  end if;
  if exists (select 1 from public.checklists c where c.id = p_new_id) then
    return p_new_id;
  end if;
  if p_kind is null or p_kind not in ('template', 'active') then
    raise exception 'Unknown checklist kind.' using errcode = '22023';
  end if;

  select * into v_source from public.checklists c where c.id = p_source_id;
  if not found then
    raise exception 'Checklist not found.' using errcode = 'P0002';
  end if;

  if p_kind = 'template' then
    insert into public.checklists (id, kind, name)
    values (p_new_id, 'template', coalesce(v_name, v_source.name, 'Trip checklist'));
  else
    insert into public.checklists (id, kind, name, destination, departs_on, source_template_id)
    values (p_new_id, 'active', v_name, nullif(btrim(p_destination), ''), p_departs_on,
            case when v_source.kind = 'template' then v_source.id else v_source.source_template_id end);
  end if;

  -- New ids are derived from the new checklist's id, so items can point at
  -- their copied category.
  insert into public.checklist_categories (id, checklist_id, name, position)
  select md5(p_new_id::text || ':' || k.id::text)::uuid, p_new_id, k.name, k.position
  from public.checklist_categories k
  where k.checklist_id = v_source.id
  order by k.position, k.created_at;

  insert into public.checklist_items (checklist_id, category_id, label, notes, position, checked)
  select p_new_id,
         case when i.category_id is null then null else md5(p_new_id::text || ':' || i.category_id::text)::uuid end,
         i.label, i.notes, i.position, false
  from public.checklist_items i
  where i.checklist_id = v_source.id
  order by i.position, i.created_at;

  return p_new_id;
end;
$$;

-- Set the order of a checklist's categories and items in one step: each
-- listed id gets its index as its position. Ids from another checklist are
-- ignored.
create function public.set_checklist_order(p_checklist_id uuid, p_category_ids uuid[], p_item_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if cardinality(coalesce(p_category_ids, '{}')) > 50 or cardinality(coalesce(p_item_ids, '{}')) > 500 then
    raise exception 'Too many entries to reorder.' using errcode = '54000';
  end if;
  perform 1 from public.checklists c where c.id = p_checklist_id for update;
  if not found then
    raise exception 'Checklist not found.' using errcode = 'P0002';
  end if;

  update public.checklist_categories k set position = o.ord - 1
  from unnest(coalesce(p_category_ids, '{}')) with ordinality as o (id, ord)
  where k.id = o.id and k.checklist_id = p_checklist_id and k.position is distinct from o.ord - 1;

  update public.checklist_items i set position = o.ord - 1
  from unnest(coalesce(p_item_ids, '{}')) with ordinality as o (id, ord)
  where i.id = o.id and i.checklist_id = p_checklist_id and i.position is distinct from o.ord - 1;
end;
$$;

-- Permanent deletes (T3), owner only. Each returns whether something was
-- deleted; deleting something already gone is not an error, so a retried
-- request is harmless.

-- A checklist or template with its categories and items. Checklists started
-- from a template keep everything (they only lose the "from" label).
create function public.delete_checklist(p_checklist_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.checklists c where c.id = p_checklist_id and c.owner_id = auth.uid();
  return found;
end;
$$;

-- A category. Its items stay, without a category, unless p_delete_items.
create function public.delete_checklist_category(p_category_id uuid, p_delete_items boolean default false)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(p_delete_items, false) then
    delete from public.checklist_items i where i.category_id = p_category_id and i.owner_id = auth.uid();
  end if;
  delete from public.checklist_categories k where k.id = p_category_id and k.owner_id = auth.uid();
  return found;
end;
$$;

-- One item.
create function public.delete_checklist_item(p_item_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.checklist_items i where i.id = p_item_id and i.owner_id = auth.uid();
  return found;
end;
$$;

revoke all on function
  public.copy_checklist(uuid, uuid, text, text, text, date),
  public.set_checklist_order(uuid, uuid[], uuid[]),
  public.delete_checklist(uuid),
  public.delete_checklist_category(uuid, boolean),
  public.delete_checklist_item(uuid)
from public, anon;
grant execute on function
  public.copy_checklist(uuid, uuid, text, text, text, date),
  public.set_checklist_order(uuid, uuid[], uuid[]),
  public.delete_checklist(uuid),
  public.delete_checklist_category(uuid, boolean),
  public.delete_checklist_item(uuid)
to authenticated;
