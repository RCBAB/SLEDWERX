-- =============================================================================
-- SledWerx — Migration 21: Parts Inventory Stage 1 refinements
--
-- Additive only: no existing row, function, policy or grant is changed.
--
-- 1. Conditions of one part (New / Used / Rebuilt / not set) on one inventory
--    card. Each condition stays its own part record, so stock, stock history,
--    service deductions and every Migration 20 function work exactly as
--    before. parts.variant_of links a condition record to the group's first
--    record (the "group root"). The link is set only explicitly by the app
--    (when stock of another condition is added to a part); parts are never
--    grouped because their numbers match.
--    - A group has at most one active record per condition (unique index), so
--      a retried or simultaneous "add Used stock" never creates two Used
--      records.
--    - Groups are one level deep, owner-only, and only active parts can be
--      grouped under an active root.
-- 2. Shopping list items for a specific snowmobile (shopping_items.sled_id),
--    without needing a board task or an issue. Only the owner's own
--    snowmobiles (the shopping list is private to its owner).
-- 3. Received parts awaiting installation: shopping_items.installed_on is set
--    when a received item has been installed, so it no longer shows as
--    outstanding. Informational only: nothing reads it for ride readiness.
--
-- Existing data: every existing part is its own group (variant_of null);
-- every existing shopping item has no snowmobile and is not marked installed.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Condition groups
-- -----------------------------------------------------------------------------
alter table public.parts
  add column variant_of uuid references public.parts (id) on delete set null,
  add constraint parts_variant_not_self check (variant_of is null or variant_of <> id);

comment on column public.parts.variant_of is
  'Condition groups (Migration 21): the group root this record is another condition of (null = its own root).';

-- One active record per condition in a group (not set = '').
create unique index parts_one_per_condition
  on public.parts (owner_id, coalesce(variant_of, id), coalesce(condition, ''))
  where deleted_at is null;
create index parts_variant_of_idx on public.parts (variant_of) where variant_of is not null;

-- The group root must be the owner's own active part, and not itself in
-- another group; a root with records under it can't join another group.
create function private.tg_parts_variant_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_root record;
begin
  if new.variant_of is null or (tg_op = 'UPDATE' and new.variant_of is not distinct from old.variant_of) then
    return new;
  end if;
  -- Locked: the root can't join another group while this record joins it.
  select p.owner_id, p.variant_of, p.deleted_at into v_root
  from public.parts p where p.id = new.variant_of
  for share;
  if not found or v_root.owner_id <> new.owner_id then
    raise exception 'Part not found.' using errcode = '23503';
  end if;
  if v_root.variant_of is not null then
    raise exception 'Choose the main record of that part.' using errcode = '23514';
  end if;
  if v_root.deleted_at is not null then
    raise exception 'Restore this part before changing its stock.' using errcode = '42501';
  end if;
  if exists (select 1 from public.parts c where c.variant_of = new.id) then
    raise exception 'This part already has other conditions grouped under it.' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- "variants" runs after "guard" (owner_id set) in name order.
create trigger variants before insert or update of variant_of on public.parts
  for each row execute function private.tg_parts_variant_check();

-- -----------------------------------------------------------------------------
-- 2 and 3. Shopping list: for a snowmobile; installed
-- -----------------------------------------------------------------------------
alter table public.shopping_items
  add column sled_id uuid references public.sleds (id) on delete set null,
  add column installed_on date,
  add constraint shopping_items_installed_when_received check (installed_on is null or status = 'received');

comment on column public.shopping_items.sled_id is
  'Migration 21: the snowmobile this item is for (null = garage inventory).';
comment on column public.shopping_items.installed_on is
  'Migration 21: when a received item was installed (no longer outstanding). Informational only.';

create index shopping_items_sled_idx on public.shopping_items (sled_id) where sled_id is not null and deleted_at is null;

create function private.tg_shopping_items_sled_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sled_id is not null and (tg_op = 'INSERT' or new.sled_id is distinct from old.sled_id)
     and not exists (select 1 from public.sleds s where s.id = new.sled_id and s.owner_id = new.owner_id) then
    raise exception 'Choose one of your own snowmobiles.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- "links_sled" runs after "guard" (owner_id set) in name order.
create trigger links_sled before insert or update of sled_id on public.shopping_items
  for each row execute function private.tg_shopping_items_sled_check();

revoke all on function private.tg_parts_variant_check(), private.tg_shopping_items_sled_check()
from public, anon, authenticated;
