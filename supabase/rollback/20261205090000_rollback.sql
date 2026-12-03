-- =============================================================================
-- SledWerx — ROLLBACK for Migration 19
--   20261205090000_maintenance_package_templates.sql (Item 7a)
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Removes Migration 19's functions, triggers, constraints, index and
--   columns, and its migration-history entry. All in ONE transaction.
-- * Board items created or updated by applying a package stay exactly as they
--   are (ordinary board items with their settings, starting points and
--   history); only their package link columns are removed. Packages and
--   package items stay; only their template settings are removed. Service
--   records, readings, checks and the audit history are not touched.
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261205090000';
-- * REFUSES while any package item has template settings or any board item
--   has a package link, because those would be lost, unless also confirmed:
--       set sledwerx.rollback_discard_package_settings = 'yes';
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

-- 1. Safety checks.
do $$
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261205090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261205090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'maintenance_plans' and column_name = 'source_package_id') then
    raise exception 'Migration 19 (maintenance package templates) is not applied here. Nothing was changed.';
  end if;
end $$;

set local lock_timeout = '10s';
lock table public.maintenance_packages, public.maintenance_package_tasks, public.maintenance_plans in share row exclusive mode;

do $$
declare
  v_items integer;
  v_links integer;
begin
  select count(*) into v_items from public.maintenance_package_tasks
  where tracks <> 'replacement' or replace_as_needed or inspect_each_reading
     or num_nonnulls(interval_mi, interval_hours, interval_days, season_due_month, season_due_day, season_kind,
                     inspect_interval_mi, inspect_interval_hours, inspect_interval_days,
                     inspect_season_month, inspect_season_day, inspect_season_kind) > 0;
  select count(*) into v_links from public.maintenance_plans where source_package_id is not null;
  if (v_items > 0 or v_links > 0)
     and current_setting('sledwerx.rollback_discard_package_settings', true) is distinct from 'yes' then
    raise exception 'Package settings or links exist (% package items with settings, % board items linked to a package). They would be lost. To discard them, also run  set sledwerx.rollback_discard_package_settings = ''yes'';  first. Nothing was changed.',
      v_items, v_links;
  end if;
end $$;

-- 2. Functions (public first: package_link_status uses package_template).
drop function public.preview_package_application(uuid, uuid[], uuid[]);
drop function public.apply_maintenance_package(uuid, jsonb);
drop function public.preview_package_sync(uuid, uuid[]);
drop function public.sync_maintenance_package(uuid, jsonb);
drop function public.duplicate_maintenance_package(uuid, text);
drop function public.copy_board_to_package(uuid, uuid, uuid[]);
drop function public.package_link_status(uuid);
drop function private.package_apply_choices(uuid, jsonb, boolean);
drop function private.package_stale(text);
drop function private.package_preview(uuid, uuid[], uuid[]);
drop function private.package_require_owner(uuid);
drop function private.package_require_sleds(uuid[]);

-- 3. Triggers and their functions.
drop trigger package_link_guard on public.maintenance_plans;
drop function private.tg_maintenance_plans_package_link_guard();
drop trigger settings on public.maintenance_package_tasks;
drop function private.tg_package_tasks_settings();
drop function private.package_template(jsonb);

-- 4. Board items: the package link.
drop index public.maintenance_plans_source_package_idx;
alter table public.maintenance_plans
  drop constraint maintenance_plans_source_check,
  drop column source_package_id,
  drop column source_package_task_id,
  drop column source_settings,
  drop column source_synced_at;

-- 5. Package items: the template settings (their checks go with the columns).
alter table public.maintenance_package_tasks
  drop constraint maintenance_package_tasks_season_check,
  drop constraint maintenance_package_tasks_inspect_season_check,
  drop column tracks,
  drop column interval_mi,
  drop column interval_hours,
  drop column interval_days,
  drop column season_due_month,
  drop column season_due_day,
  drop column season_kind,
  drop column replace_as_needed,
  drop column inspect_interval_mi,
  drop column inspect_interval_hours,
  drop column inspect_interval_days,
  drop column inspect_season_month,
  drop column inspect_season_day,
  drop column inspect_season_kind,
  drop column inspect_each_reading,
  drop column settings_updated_at;

-- 6. Migration history.
delete from supabase_migrations.schema_migrations where version = '20261205090000';

-- 7. Verify.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public'
               and ((table_name = 'maintenance_plans' and column_name like 'source\_%')
                 or (table_name = 'maintenance_package_tasks' and column_name in ('tracks', 'settings_updated_at'))))
     or (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'maintenance_package_tasks') <> 12
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('public', 'private')
                  and p.proname in ('preview_package_application', 'apply_maintenance_package', 'preview_package_sync',
                                    'sync_maintenance_package', 'duplicate_maintenance_package', 'copy_board_to_package',
                                    'package_link_status', 'package_apply_choices', 'package_stale', 'package_preview',
                                    'package_require_owner', 'package_require_sleds', 'package_template',
                                    'tg_maintenance_plans_package_link_guard', 'tg_package_tasks_settings'))
     or exists (select 1 from pg_trigger where not tgisinternal and tgname in ('package_link_guard', 'settings')
                  and tgrelid in ('public.maintenance_plans'::regclass, 'public.maintenance_package_tasks'::regclass))
     or cardinality(private.cleanup_registry_problems()) <> 0 then
    raise exception 'Rollback verification failed. Nothing was changed.';
  end if;
  raise notice 'Rollback complete: Migration 19 (maintenance package templates) removed; Migrations 1-18 untouched.';
end $$;

commit;
