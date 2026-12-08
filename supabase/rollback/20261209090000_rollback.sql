-- =============================================================================
-- SledWerx — ROLLBACK for Migration 21
--   20261209090000_parts_conditions_and_sled_orders.sql
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Removes parts.variant_of (condition groups), shopping_items.sled_id and
--   shopping_items.installed_on, their index, checks and triggers, and the
--   migration-history entry. All in ONE transaction.
-- * Parts, stock, stock history and shopping list items stay. Condition
--   records simply show as separate parts again; items lose their snowmobile
--   and installed date.
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261209090000';
-- * REFUSES while any part is grouped, or any item has a snowmobile or an
--   installed date (that information would be lost), unless also confirmed:
--       set sledwerx.rollback_discard_groups = 'yes';
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

do $$
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261209090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261209090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'parts' and column_name = 'variant_of') then
    raise exception 'Migration 21 is not applied here. Nothing was changed.';
  end if;
end $$;

set local lock_timeout = '10s';
lock table public.parts, public.shopping_items in share row exclusive mode;

do $$
declare
  v_groups integer;
  v_items integer;
begin
  select count(*) into v_groups from public.parts where variant_of is not null;
  select count(*) into v_items from public.shopping_items where sled_id is not null or installed_on is not null;
  if (v_groups > 0 or v_items > 0)
     and current_setting('sledwerx.rollback_discard_groups', true) is distinct from 'yes' then
    raise exception 'Data would be lost: % grouped condition record(s), % shopping item(s) with a snowmobile or installed date. To discard it, also run  set sledwerx.rollback_discard_groups = ''yes'';  Nothing was changed.',
      v_groups, v_items;
  end if;
end $$;

drop trigger variants on public.parts;
drop trigger links_sled on public.shopping_items;
drop function private.tg_parts_variant_check();
drop function private.tg_shopping_items_sled_check();
drop index public.parts_one_per_condition;
drop index public.parts_variant_of_idx;
drop index public.shopping_items_sled_idx;
alter table public.parts drop constraint parts_variant_not_self, drop column variant_of;
alter table public.shopping_items drop constraint shopping_items_installed_when_received,
  drop column sled_id, drop column installed_on;

delete from supabase_migrations.schema_migrations where version = '20261209090000';

do $$
begin
  if cardinality(private.cleanup_registry_problems()) > 0 then
    raise exception 'Cleanup registry problems after the rollback: %. Nothing was changed.', private.cleanup_registry_problems();
  end if;
  raise notice 'Rollback complete: Migration 21 removed.';
end $$;

commit;
