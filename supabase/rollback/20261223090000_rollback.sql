-- =============================================================================
-- SledWerx — ROLLBACK for Migration 22
--   20261223090000_trip_checklists.sql
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Removes Trip Checklist: the checklists, checklist_categories and
--   checklist_items tables, their triggers, policies and functions, and the
--   migration-history entry. All in ONE transaction. Nothing else in the
--   database depends on them.
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261223090000';
-- * REFUSES while any checklist or template exists (they would be lost),
--   unless also confirmed:
--       set sledwerx.rollback_discard_checklists = 'yes';
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

do $$
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261223090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261223090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  if to_regclass('public.checklists') is null then
    raise exception 'Migration 22 is not applied here. Nothing was changed.';
  end if;
end $$;

set local lock_timeout = '10s';
lock table public.checklists, public.checklist_categories, public.checklist_items in access exclusive mode;

do $$
declare
  v_lists integer;
begin
  select count(*) into v_lists from public.checklists;
  if v_lists > 0 and current_setting('sledwerx.rollback_discard_checklists', true) is distinct from 'yes' then
    raise exception 'Data would be lost: % checklist(s) and template(s). To discard them, also run  set sledwerx.rollback_discard_checklists = ''yes'';  Nothing was changed.',
      v_lists;
  end if;
end $$;

drop function public.delete_checklist_item(uuid);
drop function public.delete_checklist_category(uuid, boolean);
drop function public.delete_checklist(uuid);
drop function public.set_checklist_order(uuid, uuid[], uuid[]);
drop function public.copy_checklist(uuid, uuid, text, text, text, date);
drop table public.checklist_items;
drop table public.checklist_categories;
drop table public.checklists;
drop function private.tg_checklist_child_guard();
drop function private.tg_checklist_guard();
delete from supabase_migrations.schema_migrations where version = '20261223090000';

do $$
begin
  if cardinality(private.cleanup_registry_problems()) > 0 then
    raise exception 'Cleanup registry problems after the rollback: %. Nothing was changed.', private.cleanup_registry_problems();
  end if;
  raise notice 'Rollback complete: Migration 22 removed.';
end $$;

commit;
