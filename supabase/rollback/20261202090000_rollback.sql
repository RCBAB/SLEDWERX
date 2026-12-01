-- =============================================================================
-- SledWerx — ROLLBACK for Migration 17
--   20261202090000_sled_photo_zoom_range.sql
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Puts back Migration 16's zoom check (1-3) and its column comment, and
--   removes Migration 17's migration-history entry. All in ONE transaction.
-- * REFUSES (fix forward instead) while any snowmobile's saved framing uses a
--   zoom below 1.0x: nothing is changed or clamped.
-- * Roll back the app version that allows zooming out first.
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261202090000';
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

-- 1. Safety checks.
do $$
declare
  v_rows bigint;
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261202090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261202090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  select count(*) into v_rows from public.sleds where photo_zoom < 1;
  if v_rows > 0 then
    raise exception 'Rollback aborted: % snowmobile photo(s) are zoomed out below 1.0x. Fix forward instead.', v_rows;
  end if;
end $$;

-- 2. Migration 16's zoom check and comment, exactly as they were.
alter table public.sleds drop constraint sleds_photo_zoom_check;
alter table public.sleds
  add constraint sleds_photo_zoom_check check (photo_zoom between 1 and 3);
comment on column public.sleds.photo_zoom is
  'Migration 16: zoom in Fill, 1 to 3, around the focal point (never shows empty space).';

-- 3. Migration history.
delete from supabase_migrations.schema_migrations where version = '20261202090000';

-- 4. Verify.
do $$
begin
  if (select pg_get_constraintdef(oid) from pg_constraint
      where conrelid = 'public.sleds'::regclass and conname = 'sleds_photo_zoom_check')
     is distinct from 'CHECK (((photo_zoom >= (1)::numeric) AND (photo_zoom <= (3)::numeric)))' then
    raise exception 'Rollback verification failed: the zoom check is not Migration 16''s. Nothing was changed.';
  end if;
  raise notice 'Rollback complete: Migration 17 removed; Migrations 1-16 untouched.';
end $$;

commit;
