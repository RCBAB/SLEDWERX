-- =============================================================================
-- SledWerx — ROLLBACK for Migration 24
--   20261230090000_library_task_defaults.sql
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Removes Master Maintenance Templates: the built-in Library packages and
--   their items (the task defaults), the is_library column, its triggers and
--   functions, and the migration-history entry; restores the package-name
--   rule and Migration 19's settings trigger. All in ONE transaction.
-- * Board items linked to a Library lose only that link (their settings,
--   starting points and history are kept). Package settings that followed the
--   Library are ordinary settings and are kept. Library tasks are kept.
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261230090000';
-- * REFUSES while any task has defaults (they would be lost), unless also
--   confirmed:
--       set sledwerx.rollback_discard_library_defaults = 'yes';
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

do $$
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261230090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261230090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'maintenance_packages' and column_name = 'is_library') then
    raise exception 'Migration 24 is not applied here. Nothing was changed.';
  end if;
end $$;

set local lock_timeout = '10s';
lock table public.maintenance_tasks, public.maintenance_packages, public.maintenance_package_tasks, public.maintenance_plans
  in share row exclusive mode;

do $$
declare
  v_defaults integer;
begin
  select count(*) into v_defaults
  from public.maintenance_package_tasks pt
  join public.maintenance_packages k on k.id = pt.package_id and k.is_library
  where pt.deleted_at is null
    and (pt.tracks <> 'replacement' or num_nonnulls(pt.interval_mi, pt.interval_hours, pt.interval_days, pt.season_due_month,
           pt.inspect_interval_mi, pt.inspect_interval_hours, pt.inspect_interval_days, pt.inspect_season_month) > 0
         or pt.replace_as_needed or pt.inspect_each_reading);
  if v_defaults > 0 and current_setting('sledwerx.rollback_discard_library_defaults', true) is distinct from 'yes' then
    raise exception 'Data would be lost: % task default(s) would be removed. To accept that, also run  set sledwerx.rollback_discard_library_defaults = ''yes'';  Nothing was changed.',
      v_defaults;
  end if;
end $$;

-- Board items keep their settings; only the link to a Library goes.
update public.maintenance_plans p set
  source_package_id = null, source_package_task_id = null, source_settings = null, source_synced_at = null,
  version = p.version
where p.source_package_id in (select k.id from public.maintenance_packages k where k.is_library);

drop trigger library_package on public.maintenance_tasks;
drop trigger library_guard on public.maintenance_package_tasks;
drop trigger library_inherit on public.maintenance_package_tasks;
drop trigger library_guard on public.maintenance_packages;

delete from public.maintenance_packages where is_library;

drop function public.library_package_id();
drop function public.link_board_item_to_library(uuid);
drop function public.copy_package_to_library(uuid, uuid[]);
drop function private.tg_tasks_library();
drop function private.tg_library_items_guard();
drop function private.tg_library_inherit();
drop function private.tg_library_package_guard();
drop function private.library_package_for(uuid);

-- Migration 19's settings trigger function, verbatim.
create or replace function private.tg_package_tasks_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is null and (tg_op = 'INSERT' or old.deleted_at is not null) then
    perform 1 from public.maintenance_packages k where k.id = new.package_id for no key update;
    if (select count(*) from public.maintenance_package_tasks pt
        where pt.package_id = new.package_id and pt.deleted_at is null and pt.id <> new.id) >= 200 then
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

drop index public.maintenance_packages_library_uniq;
drop index public.maintenance_packages_name_uniq;
create unique index maintenance_packages_name_uniq
  on public.maintenance_packages (owner_id, lower(btrim(name)))
  where deleted_at is null;
alter table public.maintenance_packages drop column is_library;
delete from supabase_migrations.schema_migrations where version = '20261230090000';

do $$
begin
  if cardinality(private.cleanup_registry_problems()) > 0 then
    raise exception 'Cleanup registry problems after the rollback: %. Nothing was changed.', private.cleanup_registry_problems();
  end if;
  raise notice 'Rollback complete: Migration 24 removed.';
end $$;

commit;
