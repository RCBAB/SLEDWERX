-- =============================================================================
-- SledWerx — ROLLBACK for Migration 23
--   20261228090000_checklist_finished.sql
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Removes Finish Checklist: the checklists.finished_at column, its check
--   constraint and the migration-history entry. All in ONE transaction.
--   Checklists, items and templates are kept; finished checklists simply
--   become active again.
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261228090000';
-- * REFUSES while any checklist is marked finished (that status would be
--   lost), unless also confirmed:
--       set sledwerx.rollback_discard_finished = 'yes';
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

do $$
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261228090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261228090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'checklists' and column_name = 'finished_at') then
    raise exception 'Migration 23 is not applied here. Nothing was changed.';
  end if;
end $$;

set local lock_timeout = '10s';
lock table public.checklists in access exclusive mode;

do $$
declare
  v_finished integer;
begin
  select count(*) into v_finished from public.checklists where finished_at is not null;
  if v_finished > 0 and current_setting('sledwerx.rollback_discard_finished', true) is distinct from 'yes' then
    raise exception 'Data would be lost: % finished checklist(s) would become active. To accept that, also run  set sledwerx.rollback_discard_finished = ''yes'';  Nothing was changed.',
      v_finished;
  end if;
end $$;

alter table public.checklists
  drop constraint checklists_template_not_finished,
  drop column finished_at;
delete from supabase_migrations.schema_migrations where version = '20261228090000';

do $$
begin
  if cardinality(private.cleanup_registry_problems()) > 0 then
    raise exception 'Cleanup registry problems after the rollback: %. Nothing was changed.', private.cleanup_registry_problems();
  end if;
  raise notice 'Rollback complete: Migration 23 removed.';
end $$;

commit;
