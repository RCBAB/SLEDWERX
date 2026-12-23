-- =============================================================================
-- SledWerx migration 24: Master Maintenance Templates (Item 7g)
--
-- Plan: docs/master-maintenance-templates-plan.md (approved 2026-12-23).
--
-- Library task defaults live in one built-in "Library" package per owner, so
-- Migration 19's package functions (preview, apply, synchronize, copy from a
-- board, board link status) work on them unchanged.
--
-- * maintenance_packages gains is_library. At most one per owner; never
--   renamed, deleted, restored or un-flagged; created only by the database;
--   excluded from the package-name rule, so a user package may also be called
--   "Library".
-- * The Library package always holds every active library task (never
--   snowmobile-only tasks): a new or restored library task is added to it,
--   and deleting a task already removes its package items (Migration 2). Its
--   items can't be removed on their own. Existing owners' library tasks are
--   added once by this migration, with no defaults (tracks replacement,
--   nothing scheduled), which is what package items start with today.
-- * The Library can hold up to 500 tasks; other packages stay at 200.
-- * Inheritance: when a Library item's settings change, package items of the
--   same task in the owner's other active packages whose settings equal the
--   Library's previous settings get the new settings, in the same
--   transaction. Package items with their own settings are never changed.
--   Board items are never changed here: they follow only through the
--   existing Synchronize preview.
-- * link_board_item_to_library: links one of the owner's board items to the
--   Library when its settings equal the task's defaults (used after adding a
--   single task with unchanged defaults). Never changes settings.
-- * copy_package_to_library: copies chosen package items' settings into the
--   Library (the app shows which defaults would be replaced first).
--
-- Unchanged: existing packages, package items and board items (no row is
-- updated), service records, checks, readings, starting points, history,
-- maintenance_board, save_maintenance_entry (Complete Package), the cleanup
-- registry, Trip Checklist and Parts. Row-level security is unchanged.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The built-in Library package
-- -----------------------------------------------------------------------------
alter table public.maintenance_packages
  add column is_library boolean not null default false;

comment on column public.maintenance_packages.is_library is
  'Migration 24: the owner''s built-in Library package, holding every library task with its default settings. Created and kept complete by the database; cannot be renamed or deleted.';

create unique index maintenance_packages_library_uniq
  on public.maintenance_packages (owner_id) where is_library;

drop index public.maintenance_packages_name_uniq;
create unique index maintenance_packages_name_uniq
  on public.maintenance_packages (owner_id, lower(btrim(name)))
  where deleted_at is null and not is_library;

-- Runs after the existing guard (name order), which has already set owner_id
-- and the deletion stamps.
create function private.tg_library_package_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.is_library and current_user in ('authenticated', 'anon') then
      raise exception 'The Library is created automatically.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.is_library is distinct from old.is_library then
    raise exception 'The Library can''t be changed into a package, or a package into the Library.' using errcode = '42501';
  end if;
  if old.is_library and (new.name is distinct from old.name or new.deleted_at is distinct from old.deleted_at) then
    raise exception 'The Library can''t be renamed or deleted.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger library_guard before insert or update on public.maintenance_packages
  for each row execute function private.tg_library_package_guard();

-- The owner's Library package, created on first use.
create function private.library_package_for(p_owner uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select k.id into v_id from public.maintenance_packages k where k.owner_id = p_owner and k.is_library;
  if v_id is null then
    insert into public.maintenance_packages (owner_id, name, is_library)
    values (p_owner, 'Library', true)
    on conflict (owner_id) where is_library do nothing;
    select k.id into v_id from public.maintenance_packages k where k.owner_id = p_owner and k.is_library;
  end if;
  return v_id;
end;
$$;

-- The signed-in user's Library package id (created if needed).
create function public.library_package_id()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to use your library.' using errcode = '42501';
  end if;
  return private.library_package_for(auth.uid());
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Keep the Library complete
-- -----------------------------------------------------------------------------
-- After a library task is added or restored (after cascade_schedules, which
-- restores the items deleted with it): add it to the Library if it isn't there.
create function private.tg_tasks_library()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pkg uuid;
begin
  if new.owner_id is null or new.deleted_at is not null
     or (tg_op = 'UPDATE' and old.deleted_at is null) then
    return null;
  end if;
  v_pkg := private.library_package_for(new.owner_id);
  if not exists (select 1 from public.maintenance_package_tasks pt
                 where pt.package_id = v_pkg and pt.task_id = new.id and pt.deleted_at is null) then
    insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position)
    values (v_pkg, new.owner_id, new.id,
            coalesce((select max(pt.position) + 1 from public.maintenance_package_tasks pt
                      where pt.package_id = v_pkg and pt.deleted_at is null), 0));
  end if;
  return null;
end;
$$;

create trigger library_package after insert or update of deleted_at on public.maintenance_tasks
  for each row execute function private.tg_tasks_library();

-- A Library item leaves only with its task (delete the task instead).
create function private.tg_library_items_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is null and new.deleted_at is not null
     and exists (select 1 from public.maintenance_packages k where k.id = new.package_id and k.is_library)
     and exists (select 1 from public.maintenance_tasks t where t.id = new.task_id and t.deleted_at is null) then
    raise exception 'Tasks leave your library only when you delete the task.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger library_guard before update on public.maintenance_package_tasks
  for each row execute function private.tg_library_items_guard();

-- Migration 19's settings trigger, with the Library's 500-task limit.
create or replace function private.tg_package_tasks_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_library boolean;
  v_limit integer;
begin
  if new.deleted_at is null and (tg_op = 'INSERT' or old.deleted_at is not null) then
    select k.is_library into v_library from public.maintenance_packages k where k.id = new.package_id for no key update;
    v_limit := 200;
    if v_library then
      v_limit := 500;
    end if;
    if (select count(*) from public.maintenance_package_tasks pt
        where pt.package_id = new.package_id and pt.deleted_at is null and pt.id <> new.id)
       >= v_limit then
      if v_library then
        raise exception 'Your library can hold up to 500 tasks.' using errcode = '23514';
      end if;
      raise exception 'A package can hold up to 200 tasks.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'INSERT' then
    new.settings_updated_at := now();
  elsif private.package_template(to_jsonb(new)) is distinct from private.package_template(to_jsonb(old)) then
    new.settings_updated_at := now();
  else
    new.settings_updated_at := old.settings_updated_at;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Packages follow the Library (items that use the Library settings)
-- -----------------------------------------------------------------------------
create function private.tg_library_inherit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null
     or private.package_template(to_jsonb(new)) is not distinct from private.package_template(to_jsonb(old))
     or not exists (select 1 from public.maintenance_packages k where k.id = new.package_id and k.is_library) then
    return null;
  end if;
  update public.maintenance_package_tasks pt set
    tracks = new.tracks, interval_mi = new.interval_mi, interval_hours = new.interval_hours,
    interval_days = new.interval_days, season_due_month = new.season_due_month,
    season_due_day = new.season_due_day, season_kind = new.season_kind,
    replace_as_needed = new.replace_as_needed, inspect_interval_mi = new.inspect_interval_mi,
    inspect_interval_hours = new.inspect_interval_hours, inspect_interval_days = new.inspect_interval_days,
    inspect_season_month = new.inspect_season_month, inspect_season_day = new.inspect_season_day,
    inspect_season_kind = new.inspect_season_kind, inspect_each_reading = new.inspect_each_reading,
    version = pt.version
  from public.maintenance_packages k
  where k.id = pt.package_id and not k.is_library and k.deleted_at is null and k.owner_id = new.owner_id
    and pt.task_id = new.task_id and pt.deleted_at is null
    and private.package_template(to_jsonb(pt)) = private.package_template(to_jsonb(old));
  return null;
end;
$$;

create trigger library_inherit after update on public.maintenance_package_tasks
  for each row execute function private.tg_library_inherit();

-- -----------------------------------------------------------------------------
-- 4. Link one board item to the Library (settings unchanged from the defaults)
-- -----------------------------------------------------------------------------
create function public.link_board_item_to_library(p_plan_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.maintenance_plans;
  v_item public.maintenance_package_tasks;
begin
  if auth.uid() is null then
    raise exception 'Sign in to use your library.' using errcode = '42501';
  end if;
  select p.* into v_plan from public.maintenance_plans p
  join public.sleds s on s.id = p.sled_id and s.owner_id = auth.uid() and s.deleted_at is null
  where p.id = p_plan_id and p.deleted_at is null
  for update of p;
  if v_plan.id is null then
    raise exception 'Board item not found.' using errcode = '42501';
  end if;
  if v_plan.source_package_id is not null then
    return false;
  end if;
  select pt.* into v_item from public.maintenance_package_tasks pt
  join public.maintenance_packages k on k.id = pt.package_id and k.is_library and k.owner_id = auth.uid()
  where pt.task_id = v_plan.task_id and pt.deleted_at is null;
  if v_item.id is null
     or private.package_template(to_jsonb(v_item)) is distinct from private.package_template(to_jsonb(v_plan)) then
    return false;
  end if;
  update public.maintenance_plans p set
    source_package_id = v_item.package_id, source_package_task_id = v_item.id,
    source_settings = private.package_template(to_jsonb(v_item)), source_synced_at = now(),
    version = v_plan.version
  where p.id = v_plan.id;
  return true;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Copy package items' settings into the Library
-- -----------------------------------------------------------------------------
create function public.copy_package_to_library(p_package_id uuid, p_package_task_ids uuid[])
returns table (updated integer, unchanged integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_library uuid;
  v_src public.maintenance_package_tasks;
  v_dst public.maintenance_package_tasks;
  v_updated integer := 0;
  v_unchanged integer := 0;
begin
  perform private.package_require_owner(p_package_id);
  if exists (select 1 from public.maintenance_packages k where k.id = p_package_id and k.is_library) then
    raise exception 'Choose one of your packages.' using errcode = '22023';
  end if;
  if p_package_task_ids is null or cardinality(p_package_task_ids) = 0 then
    raise exception 'Choose at least one task.' using errcode = '22023';
  end if;
  if cardinality(p_package_task_ids) > 200 then
    raise exception 'Choose up to 200 tasks at a time.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_package_task_ids) x(id) where not exists (
               select 1 from public.maintenance_package_tasks pt
               where pt.id = x.id and pt.package_id = p_package_id and pt.deleted_at is null)) then
    perform private.package_stale('package task');
  end if;
  v_library := private.library_package_for(auth.uid());

  for v_src in
    select pt.* from public.maintenance_package_tasks pt
    where pt.id = any (p_package_task_ids)
    order by pt.position, pt.id
  loop
    select pt.* into v_dst from public.maintenance_package_tasks pt
    where pt.package_id = v_library and pt.task_id = v_src.task_id and pt.deleted_at is null
    for update;
    if v_dst.id is null then
      perform private.package_stale('library task');
    end if;
    if private.package_template(to_jsonb(v_dst)) is not distinct from private.package_template(to_jsonb(v_src)) then
      v_unchanged := v_unchanged + 1;
    else
      update public.maintenance_package_tasks pt set
        tracks = v_src.tracks, interval_mi = v_src.interval_mi, interval_hours = v_src.interval_hours,
        interval_days = v_src.interval_days, season_due_month = v_src.season_due_month,
        season_due_day = v_src.season_due_day, season_kind = v_src.season_kind,
        replace_as_needed = v_src.replace_as_needed, inspect_interval_mi = v_src.inspect_interval_mi,
        inspect_interval_hours = v_src.inspect_interval_hours, inspect_interval_days = v_src.inspect_interval_days,
        inspect_season_month = v_src.inspect_season_month, inspect_season_day = v_src.inspect_season_day,
        inspect_season_kind = v_src.inspect_season_kind, inspect_each_reading = v_src.inspect_each_reading,
        version = v_dst.version
      where pt.id = v_dst.id;
      v_updated := v_updated + 1;
    end if;
    v_dst := null;
  end loop;
  return query select v_updated, v_unchanged;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Existing owners: one Library package each, holding their library tasks
--    (no defaults). Adds rows only; nothing existing is updated.
-- -----------------------------------------------------------------------------
insert into public.maintenance_packages (owner_id, name, is_library)
select distinct t.owner_id, 'Library', true
from public.maintenance_tasks t
where t.owner_id is not null and t.deleted_at is null;

insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position)
select k.id, t.owner_id, t.id,
       (row_number() over (partition by t.owner_id order by lower(btrim(t.name)), t.id) - 1)::integer
from public.maintenance_tasks t
join public.maintenance_packages k on k.owner_id = t.owner_id and k.is_library
where t.owner_id is not null and t.deleted_at is null;

-- -----------------------------------------------------------------------------
-- 7. Grants: signed-in users only; private helpers to nobody.
-- -----------------------------------------------------------------------------
revoke all on function
  private.tg_library_package_guard(),
  private.library_package_for(uuid),
  private.tg_tasks_library(),
  private.tg_library_items_guard(),
  private.tg_library_inherit()
from public, anon, authenticated;

revoke all on function
  public.library_package_id(),
  public.link_board_item_to_library(uuid),
  public.copy_package_to_library(uuid, uuid[])
from public, anon;

grant execute on function
  public.library_package_id(),
  public.link_board_item_to_library(uuid),
  public.copy_package_to_library(uuid, uuid[])
to authenticated;
