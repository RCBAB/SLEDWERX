-- =============================================================================
-- SledWerx — ROLLBACK for Migration 16
--   20261201090000_sled_photo_framing.sql
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Removes the snowmobile photo framing (sleds.photo_fit, photo_focus_x,
--   photo_focus_y, photo_zoom, their checks) and its trigger. Also removes
--   Migration 16's migration-history entry. All in ONE transaction.
-- * Only the saved framing is lost: photos are shown centred again, as
--   before. No photo, snowmobile or other data is changed.
-- * Roll back the app version that frames photos first (it reads and saves
--   these columns).
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261201090000';
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

-- 1. Safety checks.
do $$
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261201090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261201090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261202090000')
     or (select pg_get_constraintdef(oid) from pg_constraint
         where conrelid = 'public.sleds'::regclass and conname = 'sleds_photo_zoom_check') like '%0.25%' then
    raise exception 'Rollback aborted: Migration 17 (photo zoom range) is applied. Roll back Migration 17 first.';
  end if;
end $$;

-- 2. Migration 16's trigger, function, checks and columns. No CASCADE.
drop trigger if exists photo_framing on public.sleds;
drop function if exists private.tg_sleds_photo_framing();
alter table public.sleds drop constraint if exists sleds_photo_framing_needs_photo;
alter table public.sleds
  drop column if exists photo_fit,
  drop column if exists photo_focus_x,
  drop column if exists photo_focus_y,
  drop column if exists photo_zoom;

-- 3. Migration history.
delete from supabase_migrations.schema_migrations where version = '20261201090000';

-- 4. Verify.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sleds'
             and column_name in ('photo_fit', 'photo_focus_x', 'photo_focus_y', 'photo_zoom'))
     or exists (select 1 from pg_trigger where tgname = 'photo_framing' and tgrelid = 'public.sleds'::regclass)
     or to_regprocedure('private.tg_sleds_photo_framing()') is not null
  then
    raise exception 'Rollback verification failed: Migration 16 objects remain. Nothing was changed.';
  end if;
  raise notice 'Rollback complete: Migration 16 removed; Migrations 1-15 untouched.';
end $$;

commit;
