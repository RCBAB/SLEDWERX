-- Tests for migration 20261203090000_every_mileage_update: Every Mileage
-- Update is due only once the cumulative mileage goes up past the mileage the
-- schedule counts from. Several checks saved at the same mileage stay checked;
-- engine-hours-only updates, unchanged service records and backdated records
-- don't make anything due; corrections and odometer replacements count by the
-- cumulative total. Other schedules are unaffected.
-- Everything runs in one transaction that is rolled back. Inside it now() never
-- moves, so each step happens on its own (later) day, as it would in use.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(37);

insert into auth.users (id, email, email_confirmed_at) values
  ('d2222222-2222-2222-2222-222222222218', 'emu-owner@example.com', now());

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update on t to authenticated, anon;
create function pg_temp.v(p_k text) returns text language sql stable as $$ select v from t where k = p_k $$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create function pg_temp.status(p_task text) returns text language sql stable as $$
  select b.inspect_status from public.maintenance_board b where b.sled_id = pg_temp.v('sled')::uuid and b.task_name = p_task;
$$;
grant execute on function pg_temp.status(text) to authenticated, anon;
-- The three Every Mileage Update checks, as "A B C".
create function pg_temp.abc() returns text language sql stable as $$
  select pg_temp.status('A') || ' ' || pg_temp.status('B') || ' ' || pg_temp.status('C');
$$;
grant execute on function pg_temp.abc() to authenticated, anon;
create function pg_temp.board(p_task text) returns public.maintenance_board language sql stable as $$
  select b.* from public.maintenance_board b where b.sled_id = pg_temp.v('sled')::uuid and b.task_name = p_task;
$$;
grant execute on function pg_temp.board(text) to authenticated, anon;
-- A standalone mileage update (Update mileage / hours) on a given day; returns its id.
create function pg_temp.reading(p_days_ago int, p_mi numeric, p_hours numeric default null, p_reset boolean default false)
returns text language sql volatile as $$
  insert into public.sled_readings (sled_id, read_on, odometer_mi, engine_hours, odometer_reset)
  values (pg_temp.v('sled')::uuid, current_date - p_days_ago, p_mi, p_hours, p_reset) returning id::text;
$$;
grant execute on function pg_temp.reading(int, numeric, numeric, boolean) to authenticated;
-- Checked: Good for one task, saved with a mileage, as the app does (it stores its own reading).
create function pg_temp.check_task(p_task text, p_days_ago int, p_mi numeric) returns void language sql volatile as $$
  select public.save_maintenance_inspection(gen_random_uuid(), pg_temp.v('sled')::uuid, current_date - p_days_ago,
    jsonb_build_array(jsonb_build_object('task_id', pg_temp.v('task_' || p_task), 'outcome', 'good')),
    jsonb_build_object('odometer_mi', p_mi));
$$;
grant execute on function pg_temp.check_task(text, int, numeric) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d2222222-2222-2222-2222-222222222218","role":"authenticated"}', true);
-- A snowmobile at 0 mi, 0 h, 10 days ago.
insert into t select 'sled', public.create_sled('Polaris', 'RMK', 2024, 0, 0, null, null, current_date - 10)::text;
with created as (
  insert into public.maintenance_tasks (name)
  select n from unnest(array['A', 'B', 'C', 'Oil', 'Hours', 'Monthly', 'Preseason', 'Spring']) n returning id, name
)
insert into t select 'task_' || name, id::text from created;

-- Three Every Mileage Update checks, tracking since 10 days ago at 0 mi.
insert into public.maintenance_plans (sled_id, task_id, tracks, inspect_each_reading, inspect_baseline_on, inspect_baseline_mi,
                                      inspect_baseline_kind)
select pg_temp.v('sled')::uuid, pg_temp.v('task_' || n)::uuid, 'inspection', true, current_date - 10, 0, 'tracking'
from unnest(array['A', 'B', 'C']) n;
-- Other schedules, which must be calculated exactly as before.
insert into public.maintenance_plans (sled_id, task_id, interval_mi, last_done_on, last_done_mi)
values (pg_temp.v('sled')::uuid, pg_temp.v('task_Oil')::uuid, 100, current_date - 10, 0);
insert into public.maintenance_plans (sled_id, task_id, interval_hours, last_done_on, last_done_hours)
values (pg_temp.v('sled')::uuid, pg_temp.v('task_Hours')::uuid, 10, current_date - 10, 0);
insert into public.maintenance_plans (sled_id, task_id, tracks, inspect_interval_days, inspect_baseline_on, inspect_baseline_kind)
values (pg_temp.v('sled')::uuid, pg_temp.v('task_Monthly')::uuid, 'inspection', 30, current_date - 10, 'tracking');
insert into public.maintenance_plans (sled_id, task_id, tracks, inspect_interval_mi, inspect_baseline_on, inspect_baseline_mi,
                                      inspect_baseline_kind)
values (pg_temp.v('sled')::uuid, pg_temp.v('task_Preseason')::uuid, 'inspection', 15, current_date - 10, 0, 'tracking');
insert into public.maintenance_plans (sled_id, task_id, interval_days, last_done_on)
values (pg_temp.v('sled')::uuid, pg_temp.v('task_Spring')::uuid, 365, current_date - 10);

-- ---------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------
reset role;
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'maintenance_board'), 73,
  'the board has exactly the same 73 columns');
select is((select max(version) from supabase_migrations.schema_migrations) >= '20261203090000', true, 'Migration 18 is applied');
set local role authenticated;

-- ---------------------------------------------------------------------------
-- The reported bug: several checks at the same mileage
-- ---------------------------------------------------------------------------
select is(pg_temp.abc(), 'good good good', 'tracking since 0 mi: nothing due yet');
select pg_temp.reading(9, 10);
select is(pg_temp.abc(), 'due due due', 'the mileage goes up from 0 to 10: all three checks are due');
select pg_temp.check_task('A', 8, 10);
select is(pg_temp.abc(), 'good due due', 'A checked at 10 mi');
select pg_temp.check_task('B', 7, 10);
select is(pg_temp.abc(), 'good good due', 'B checked at the same 10 mi: A stays checked (the bug made A due again)');
select is((select count(*)::int from public.sled_readings where sled_id = pg_temp.v('sled')::uuid and odometer_mi = 10 and deleted_at is null), 3,
  'each check still stores its own reading (reading history unchanged)');
select is((pg_temp.board('A')).inspect_due_on_reading, false, 'inspect_due_on_reading is false for A');

-- A service record saved at the unchanged mileage, then edited at the same mileage.
insert into t select 'entry', (public.save_maintenance_entry(gen_random_uuid(), pg_temp.v('sled')::uuid, current_date - 7, 'Wash',
  p_reading => jsonb_build_object('odometer_mi', 10)) ->> 'entry_id');
select is(pg_temp.abc(), 'good good due', 'a service record saved at the unchanged 10 mi makes nothing due');
select lives_ok($$ select public.update_maintenance_entry(p_entry_id => pg_temp.v('entry')::uuid,
  p_version => (select version from public.maintenance_entries where id = pg_temp.v('entry')::uuid),
  p_performed_on => current_date - 7, p_title => 'Wash and wax', p_reading => jsonb_build_object('odometer_mi', 10)) $$,
  'the service record is edited, still at 10 mi');
select is(pg_temp.abc(), 'good good due', 'editing it at the unchanged mileage makes nothing due');

-- Engine-hours-only update.
select pg_temp.reading(6, null, 5);
select is(pg_temp.abc(), 'good good due', 'an engine-hours-only update makes no mileage check due');
select is((pg_temp.board('Hours')).current_hours, 5::numeric, 'the engine-hours schedule still sees it (5 h)');

-- ---------------------------------------------------------------------------
-- A check with an increased mileage
-- ---------------------------------------------------------------------------
select pg_temp.check_task('C', 5, 15);
select is(pg_temp.abc(), 'due due good', 'C checked at 15 mi: C is checked; A and B (checked at 10) become due');
select is((pg_temp.board('C')).last_checked_mi, 15::numeric, 'C counts from 15 mi');
select pg_temp.check_task('A', 5, 15);
select pg_temp.check_task('B', 5, 15);
select is(pg_temp.abc(), 'good good good', 'A and B checked at 15 too: all checked');

-- ---------------------------------------------------------------------------
-- A legitimate odometer correction
-- ---------------------------------------------------------------------------
insert into t select 'typo', pg_temp.reading(4, 150);
select is(pg_temp.abc(), 'due due due', 'a mileage update to 150 (a typo) makes all three due');
update public.sled_readings set odometer_mi = 15, version = version where id = pg_temp.v('typo')::uuid;
select is(pg_temp.abc(), 'good good good', 'corrected to 15 (unchanged mileage): all checked again');
update public.sled_readings set odometer_mi = 16, version = version where id = pg_temp.v('typo')::uuid;
select is(pg_temp.abc(), 'due due due', 'corrected to 16 (a real increase): all due');
update public.sled_readings set deleted_at = now(), version = version where id = pg_temp.v('typo')::uuid;
select is(pg_temp.abc(), 'good good good', 'the reading removed: all checked again');

-- ---------------------------------------------------------------------------
-- Odometer replacement (a new meter starting at 0)
-- ---------------------------------------------------------------------------
select pg_temp.reading(3, 0, null, true);
select is((pg_temp.board('A')).current_mi, 15::numeric, 'a new odometer at 0 continues the cumulative total (15 mi)');
select is(pg_temp.abc(), 'good good good', 'replacing the odometer is not a mileage increase');
select pg_temp.reading(2, 5);
select is((pg_temp.board('A')).current_mi, 20::numeric, '5 mi on the new odometer: 20 mi in total');
select is(pg_temp.abc(), 'due due due', 'riding on the new odometer makes all three due');
select pg_temp.check_task('A', 2, 5);
select is((pg_temp.board('A')).last_checked_mi, 20::numeric, 'A checked at 5 on the new odometer counts from 20 mi in total');
select is(pg_temp.abc(), 'good due due', 'A checked on the new odometer');

-- ---------------------------------------------------------------------------
-- A backdated service record
-- ---------------------------------------------------------------------------
select public.save_maintenance_entry(gen_random_uuid(), pg_temp.v('sled')::uuid, current_date - 9, 'Old receipt',
  p_reading => jsonb_build_object('odometer_mi', 10),
  p_tasks => jsonb_build_array(jsonb_build_object('task_id', pg_temp.v('task_B'), 'done', true)));
select is((pg_temp.board('B')).last_checked_on, current_date - 5, 'a backdated service record does not move B''s newest check');
select is(pg_temp.abc(), 'good due due', 'a backdated service record makes nothing due and clears nothing');

-- ---------------------------------------------------------------------------
-- No mileage to count from: the first newer mileage reading counts (as before)
-- ---------------------------------------------------------------------------
select public.save_maintenance_inspection(gen_random_uuid(), pg_temp.v('sled')::uuid, current_date - 1,
  jsonb_build_array(jsonb_build_object('task_id', pg_temp.v('task_C'), 'outcome', 'good')), null);
select is((pg_temp.board('C')).last_checked_mi, null, 'C checked with the mileage unknown');
select is(pg_temp.status('C'), 'good', 'C is checked (it counts from the latest mileage before the check, 20 mi)');
select pg_temp.reading(1, 5);
select is(pg_temp.status('C'), 'good', 'a reading at the same mileage (5 on the new odometer, 20 in total) does not make it due');
select pg_temp.reading(0, 6);
select is(pg_temp.status('C'), 'due', 'a reading at 6 (21 in total) does');

-- ---------------------------------------------------------------------------
-- Other schedules (calculated exactly as before)
-- ---------------------------------------------------------------------------
select is((pg_temp.board('Oil')).status || ' ' || (pg_temp.board('Oil')).remaining_mi, 'good 79.0', 'every 100 mi: 79 mi left at 21 mi');
select is((pg_temp.board('Hours')).status || ' ' || (pg_temp.board('Hours')).remaining_hours, 'good 5.0', 'every 10 h: 5 h left at 5 h');
select is((pg_temp.board('Monthly')).inspect_status || ' ' || (pg_temp.board('Monthly')).inspect_remaining_days, 'good 20',
  'a check every 30 days: due in 20 days, whatever the mileage');
select is((pg_temp.board('Preseason')).inspect_status, 'overdue', 'a check every 15 mi from 0: overdue at 21 mi');
select is((pg_temp.board('Spring')).status || ' ' || (pg_temp.board('Spring')).remaining_days, 'good 355', 'every 365 days: 355 days left');

select * from finish();
rollback;
