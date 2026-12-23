-- Tests for migration 20261230090000_library_task_defaults (Item 7g):
-- one built-in, protected Library package per owner holds every library task
-- and its default settings; packages follow Library changes only where they
-- use the Library settings; boards are never changed except through the
-- existing apply and synchronize functions; single board items can be linked;
-- package settings can be copied into the Library; owner only throughout.
-- Everything runs in one transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(59);

-- O owner, E editor of O's sled, X another owner.
insert into auth.users (id, email, email_confirmed_at) values
  ('30000000-0000-0000-0000-000000000001', 'lib-owner@example.com', now()),
  ('30000000-0000-0000-0000-000000000002', 'lib-editor@example.com', now()),
  ('30000000-0000-0000-0000-000000000003', 'lib-other@example.com', now());

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update on t to authenticated, anon;
create function pg_temp.v(p_k text) returns text language sql stable as $$ select v from t where k = p_k $$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated, anon;
create function pg_temp.task(p_name text) returns uuid language sql stable security definer as $$
  select id from public.maintenance_tasks where owner_id = '30000000-0000-0000-0000-000000000001' and name = p_name and deleted_at is null;
$$;
grant execute on function pg_temp.task(text) to authenticated, anon;
create function pg_temp.lib() returns uuid language sql stable security definer as $$
  select id from public.maintenance_packages where owner_id = '30000000-0000-0000-0000-000000000001' and is_library;
$$;
grant execute on function pg_temp.lib() to authenticated, anon;
create function pg_temp.item(p_pkg uuid, p_task text) returns public.maintenance_package_tasks language sql stable security definer as $$
  select * from public.maintenance_package_tasks where package_id = p_pkg and task_id = pg_temp.task(p_task) and deleted_at is null;
$$;
grant execute on function pg_temp.item(uuid, text) to authenticated, anon;
create function pg_temp.plan(p_task text) returns public.maintenance_plans language sql stable security definer as $$
  select * from public.maintenance_plans where sled_id = pg_temp.v('s1')::uuid and task_id = pg_temp.task(p_task) and deleted_at is null;
$$;
grant execute on function pg_temp.plan(text) to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Schema and privileges
-- ---------------------------------------------------------------------------
select has_column('public', 'maintenance_packages', 'is_library', 'packages have is_library');
select col_default_is('public', 'maintenance_packages', 'is_library', 'false', 'is_library defaults to false');
select is((select count(*)::int from unnest(array[
             'public.library_package_id()', 'public.link_board_item_to_library(uuid)',
             'public.copy_package_to_library(uuid,uuid[])']) f
           where has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')),
  3, 'the three new functions are for signed-in users only');
select is((select count(*)::int from unnest(array[
             'private.library_package_for(uuid)', 'private.tg_tasks_library()', 'private.tg_library_inherit()',
             'private.tg_library_items_guard()', 'private.tg_library_package_guard()']) f
           where has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')),
  0, 'the private helpers cannot be called directly');
select is((select count(*)::int from pg_proc where proname in ('save_maintenance_entry', 'maintenance_board_rows', 'tg_audit')
           and pg_get_functiondef(oid) like '%is_library%'), 0, 'Complete Package and the audit trigger are not changed');

-- ---------------------------------------------------------------------------
-- The Library is created with the first library task and stays complete
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('30000000-0000-0000-0000-000000000001');
insert into t select 's1', public.create_sled('Polaris', 'RMK', 2024, 1000, 50, null, null, current_date - 60)::text;
select is((select count(*)::int from public.maintenance_packages), 0, 'no Library before the first library task');
insert into public.maintenance_tasks (name) values ('Chaincase oil'), ('Spark plugs'), ('Belt'), ('Track tension');
select is((select count(*)::int from public.maintenance_packages where is_library), 1, 'one Library per owner');
select is((select name from public.maintenance_packages where is_library), 'Library', 'it is called Library');
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.lib() and deleted_at is null),
  4, 'every library task is in the Library');
select is(public.library_package_id(), pg_temp.lib(), 'library_package_id returns the owner''s Library');
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.lib()
           and tracks = 'replacement' and interval_mi is null and interval_days is null and interval_hours is null
           and not replace_as_needed and not inspect_each_reading), 4, 'new tasks start with no defaults');
insert into public.maintenance_tasks (sled_id, name) values (pg_temp.v('s1')::uuid, 'Studs');
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.lib() and deleted_at is null),
  4, 'snowmobile-only tasks are not in the Library');

-- Protection
select throws_ok($$ update public.maintenance_packages set name = 'Mine' where id = pg_temp.lib() $$,
  '42501', 'The Library can''t be renamed or deleted.', 'the Library cannot be renamed');
select throws_ok($$ update public.maintenance_packages set deleted_at = now() where id = pg_temp.lib() $$,
  '42501', 'The Library can''t be renamed or deleted.', 'the Library cannot be deleted');
select throws_ok($$ update public.maintenance_packages set is_library = false where id = pg_temp.lib() $$,
  '42501', null, 'the Library cannot be turned into a package');
select throws_ok($$ insert into public.maintenance_packages (name, is_library) values ('Second', true) $$,
  '42501', 'The Library is created automatically.', 'users cannot create a Library');
with p as (insert into public.maintenance_packages (name) values ('Library') returning id) insert into t select 'named', id::text from p;
select ok(pg_temp.v('named') is not null, 'a user package may also be called Library');
select throws_ok($$ update public.maintenance_packages set is_library = true where id = pg_temp.v('named')::uuid $$,
  '42501', null, 'a package cannot be turned into the Library');
select throws_ok($$ update public.maintenance_package_tasks set deleted_at = now() where id = (pg_temp.item(pg_temp.lib(), 'Belt')).id $$,
  '42501', 'Tasks leave your library only when you delete the task.', 'a Library item cannot be removed on its own');
-- Direct API requests cannot move a Library item or swap its task (Migration 2's check_links trigger).
select throws_ok($$ update public.maintenance_package_tasks set package_id = pg_temp.v('named')::uuid
                    where id = (pg_temp.item(pg_temp.lib(), 'Belt')).id $$,
  '42501', 'Package items cannot be moved.', 'a Library item cannot be moved to another package');
select throws_ok($$ update public.maintenance_package_tasks set task_id = pg_temp.task('Spark plugs')
                    where id = (pg_temp.item(pg_temp.lib(), 'Belt')).id $$,
  '42501', 'Package items cannot be moved.', 'a Library item''s task cannot be swapped');
select throws_ok($$ update public.maintenance_package_tasks set task_id = pg_temp.task('Spark plugs'), package_id = pg_temp.v('named')::uuid
                    where id = (pg_temp.item(pg_temp.lib(), 'Belt')).id $$,
  '42501', 'Package items cannot be moved.', 'nor both at once');
select throws_ok($$ insert into public.maintenance_package_tasks (package_id, task_id, position)
                    values (pg_temp.lib(), pg_temp.task('Belt'), 99) $$,
  '23505', null, 'the Library cannot hold a task twice');
select throws_ok($$ insert into public.maintenance_package_tasks (package_id, task_id, position)
                    values (pg_temp.lib(), pg_temp.task('Studs'), 99) $$,
  '42501', 'Only tasks from your own library can be added to a package.', 'a snowmobile-only task cannot be put in the Library');
update public.maintenance_tasks set deleted_at = now() where id = pg_temp.task('Belt');
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.lib() and deleted_at is null),
  3, 'deleting a task removes it from the Library');
update public.maintenance_tasks set deleted_at = null
  where owner_id = '30000000-0000-0000-0000-000000000001' and name = 'Belt';
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.lib() and deleted_at is null),
  4, 'restoring the task brings it back to the Library');

-- ---------------------------------------------------------------------------
-- Library defaults and inheritance
-- ---------------------------------------------------------------------------
with p as (insert into public.maintenance_packages (name) values ('Pre-season') returning id) insert into t select 'pre', id::text from p;
with p as (insert into public.maintenance_packages (name) values ('Track') returning id) insert into t select 'trk', id::text from p;
with p as (insert into public.maintenance_packages (name) values ('Old') returning id) insert into t select 'old', id::text from p;
insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position)
  select pg_temp.v(k)::uuid, '30000000-0000-0000-0000-000000000001', pg_temp.task('Chaincase oil'), 0
  from unnest(array['pre', 'trk', 'old']) k;
-- Track has its own settings; Old goes to Recently Deleted.
update public.maintenance_package_tasks set interval_mi = 500 where id = (pg_temp.item(pg_temp.v('trk')::uuid, 'Chaincase oil')).id;
update public.maintenance_packages set deleted_at = now() where id = pg_temp.v('old')::uuid;

select lives_ok($$ update public.maintenance_package_tasks set tracks = 'both', interval_mi = 1000, interval_days = 365,
                     inspect_each_reading = true where id = (pg_temp.item(pg_temp.lib(), 'Chaincase oil')).id $$,
  'the owner sets a task''s defaults with the board''s settings');
select throws_ok($$ update public.maintenance_package_tasks set interval_mi = 0 where id = (pg_temp.item(pg_temp.lib(), 'Spark plugs')).id $$,
  '23514', null, 'defaults follow the board''s rules');
select is((select (interval_mi::int, interval_days, tracks, inspect_each_reading)::text from public.maintenance_package_tasks
           where id = (pg_temp.item(pg_temp.v('pre')::uuid, 'Chaincase oil')).id),
  '(1000,365,both,t)', 'a package item that used the Library settings follows the new defaults');
select is((select (interval_mi::int, interval_days, tracks)::text from public.maintenance_package_tasks
           where id = (pg_temp.item(pg_temp.v('trk')::uuid, 'Chaincase oil')).id),
  '(500,,replacement)', 'a package item with its own settings is not changed');
select is((select interval_mi from public.maintenance_package_tasks
           where package_id = pg_temp.v('old')::uuid and task_id = pg_temp.task('Chaincase oil')),
  null::numeric, 'items of packages in Recently Deleted are not changed');

-- Apply the Library to the snowmobile (Migration 19's functions, unchanged).
insert into t select 'start', '{"replace": {"kind": "tracking", "on": "' || current_date || '", "mi": 1000, "hours": 50}, "inspect": {"kind": "tracking", "on": "' || current_date || '", "mi": 1000, "hours": 50}}';
select lives_ok($$
  select public.apply_maintenance_package(pg_temp.lib(), (
    select jsonb_agg(jsonb_build_object('sled_id', x.sled_id, 'package_task_id', x.package_task_id,
      'item_version', x.item_version, 'action', 'add', 'start', pg_temp.v('start')::jsonb))
    from public.preview_package_application(pg_temp.lib(), array[pg_temp.v('s1')::uuid]) x
    where x.task_name in ('Chaincase oil', 'Spark plugs')))
$$, 'the Library is added to a snowmobile in one step');
select is(((pg_temp.plan('Chaincase oil')).source_package_id, (pg_temp.plan('Chaincase oil')).interval_mi::int,
           (pg_temp.plan('Chaincase oil')).last_done_mi::int)::text,
  format('(%s,1000,1000)', pg_temp.lib()), 'the board item has the defaults, the starting point and the Library link');
select is((select count(*)::int from public.maintenance_plans where sled_id = pg_temp.v('s1')::uuid and deleted_at is null),
  2, 'only the chosen tasks are added');

-- Record history on the item, then change the defaults: the board is untouched.
update public.maintenance_plans set last_done_on = current_date - 10, last_done_mi = 900 where id = (pg_temp.plan('Chaincase oil')).id;
insert into t select 'plan_before', to_jsonb(pg_temp.plan('Chaincase oil'))::text;
update public.maintenance_package_tasks set interval_mi = 800 where id = (pg_temp.item(pg_temp.lib(), 'Chaincase oil')).id;
select is(to_jsonb(pg_temp.plan('Chaincase oil'))::text, pg_temp.v('plan_before'),
  'changing defaults never changes a board item (settings, starting points, version)');
select is((pg_temp.item(pg_temp.v('pre')::uuid, 'Chaincase oil')).interval_mi, 800::numeric,
  'the following package item follows again');
select is((select status from public.preview_package_sync(pg_temp.lib()) where task_name = 'Chaincase oil'),
  'out_of_date', 'Synchronize shows the board item as out of date');
-- Customize on the board: still out of date, flagged customized; sync keeps history.
update public.maintenance_plans set interval_days = 200 where id = (pg_temp.plan('Chaincase oil')).id;
select is((select customized from public.preview_package_sync(pg_temp.lib()) where task_name = 'Chaincase oil'),
  true, 'a board item changed on the snowmobile is flagged as customized');
select lives_ok($$
  select public.sync_maintenance_package(pg_temp.lib(), (
    select jsonb_agg(jsonb_build_object('sled_id', x.sled_id, 'action', 'sync', 'item_version', x.item_version, 'plan_id', x.plan_id, 'plan_version', x.plan_version))
    from public.preview_package_sync(pg_temp.lib()) x where x.task_name = 'Chaincase oil'))
$$, 'the owner synchronizes it after the preview');
select is(((pg_temp.plan('Chaincase oil')).interval_mi::int, (pg_temp.plan('Chaincase oil')).interval_days,
           (pg_temp.plan('Chaincase oil')).last_done_on = current_date - 10, (pg_temp.plan('Chaincase oil')).last_done_mi::int)::text,
  '(800,365,t,900)', 'synchronizing changes settings only: completion date and mileage are kept');

-- ---------------------------------------------------------------------------
-- Linking a single board item
-- ---------------------------------------------------------------------------
update public.maintenance_package_tasks set interval_hours = 25 where id = (pg_temp.item(pg_temp.lib(), 'Belt')).id;
insert into public.maintenance_plans (sled_id, task_id, interval_hours) values (pg_temp.v('s1')::uuid, pg_temp.task('Belt'), 25);
insert into public.maintenance_plans (sled_id, task_id, interval_mi) values (pg_temp.v('s1')::uuid, pg_temp.task('Track tension'), 300);
select is(public.link_board_item_to_library((pg_temp.plan('Belt')).id), true, 'an item added with unchanged defaults is linked');
select is((pg_temp.plan('Belt')).source_package_id, pg_temp.lib(), 'it is linked to the Library');
select is(public.link_board_item_to_library((pg_temp.plan('Track tension')).id), false, 'an item with other settings is not linked');
select is((pg_temp.plan('Track tension')).source_package_id, null::uuid, 'and keeps no link');
select is(public.link_board_item_to_library((pg_temp.plan('Belt')).id), false, 'an already linked item is left alone');
select throws_ok($$ update public.maintenance_plans set source_package_id = null where id = (pg_temp.plan('Belt')).id $$,
  '42501', null, 'links still cannot be written directly');

-- ---------------------------------------------------------------------------
-- Copy settings into the Library
-- ---------------------------------------------------------------------------
update public.maintenance_package_tasks set interval_mi = 3000 where id = (pg_temp.item(pg_temp.v('trk')::uuid, 'Chaincase oil')).id;
insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position, interval_days)
  values (pg_temp.v('trk')::uuid, '30000000-0000-0000-0000-000000000001', pg_temp.task('Spark plugs'), 1, 90);
select is((select (updated, unchanged)::text from public.copy_package_to_library(pg_temp.v('trk')::uuid,
            array[(pg_temp.item(pg_temp.v('trk')::uuid, 'Chaincase oil')).id, (pg_temp.item(pg_temp.v('trk')::uuid, 'Spark plugs')).id])),
  '(2,0)', 'chosen package settings are copied into the Library');
select is(((pg_temp.item(pg_temp.lib(), 'Chaincase oil')).interval_mi::int, (pg_temp.item(pg_temp.lib(), 'Spark plugs')).interval_days)::text,
  '(3000,90)', 'the Library has the copied settings');
select is((pg_temp.item(pg_temp.v('pre')::uuid, 'Chaincase oil')).interval_mi, 3000::numeric,
  'packages that use the Library settings follow the copy too');
select is((select (updated, unchanged)::text from public.copy_package_to_library(pg_temp.v('trk')::uuid,
            array[(pg_temp.item(pg_temp.v('trk')::uuid, 'Spark plugs')).id])),
  '(0,1)', 'settings already equal are reported as unchanged');
select throws_ok($$ select public.copy_package_to_library(pg_temp.lib(), array[(pg_temp.item(pg_temp.lib(), 'Belt')).id]) $$,
  '22023', null, 'the Library is not a source for itself');
select is((select (added, updated)::text from public.copy_board_to_package(pg_temp.lib(), pg_temp.v('s1')::uuid,
            array[(pg_temp.plan('Track tension')).id])),
  '(0,1)', 'copy from a board works on the Library (updates the existing default)');

-- ---------------------------------------------------------------------------
-- Owner only
-- ---------------------------------------------------------------------------
select pg_temp.as_user('30000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.maintenance_packages where owner_id = '30000000-0000-0000-0000-000000000001'),
  0, 'another user cannot see the owner''s Library');
select throws_ok($$ select public.link_board_item_to_library((pg_temp.plan('Track tension')).id) $$,
  '42501', 'Board item not found.', 'another user cannot link the owner''s board items');
select throws_ok($$ select public.copy_package_to_library(pg_temp.v('trk')::uuid, array[(pg_temp.item(pg_temp.v('trk')::uuid, 'Spark plugs')).id]) $$,
  '42501', null, 'another user cannot copy the owner''s package');
select isnt(public.library_package_id(), pg_temp.lib(), 'each user has their own Library');

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select public.library_package_id() $$, '42501', null, 'visitors cannot use the Library');

-- ---------------------------------------------------------------------------
-- The Library holds up to 500 tasks
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select pg_temp.as_user('30000000-0000-0000-0000-000000000001');
insert into public.maintenance_tasks (name) select 'Bulk ' || n from generate_series(1, 496) n;
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.lib() and deleted_at is null),
  500, 'the Library holds 500 tasks');
select throws_ok($$ insert into public.maintenance_tasks (name) values ('One too many') $$,
  '23514', 'Your library can hold up to 500 tasks.', 'the 501st library task is refused with a clear message');

select * from finish();
rollback;
