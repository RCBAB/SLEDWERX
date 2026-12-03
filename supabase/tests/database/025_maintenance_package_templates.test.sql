-- Tests for migration 20261205090000_maintenance_package_templates (Item 7a):
-- package items carry the Maintenance Board's schedule settings (identical
-- checks), packages are applied to one or several snowmobiles in one
-- all-or-nothing step with bulk starting points and overrides, duplicates are
-- detected (on the board, Recently Deleted, same name), synchronization is
-- optional and selective (customized items, newly added package tasks, never
-- deletes, keeps starting points and history), everything is owner only and
-- audited, and Complete Package is unchanged.
-- Everything runs in one transaction that is rolled back (now() never moves).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(140);

-- O owner, E editor / M mechanic / V viewer of S1, U unrelated, X another owner.
insert into auth.users (id, email, email_confirmed_at) values
  ('25000000-0000-0000-0000-000000000001', 'pkg-owner@example.com', now()),
  ('25000000-0000-0000-0000-000000000002', 'pkg-editor@example.com', now()),
  ('25000000-0000-0000-0000-000000000003', 'pkg-mechanic@example.com', now()),
  ('25000000-0000-0000-0000-000000000004', 'pkg-viewer@example.com', now()),
  ('25000000-0000-0000-0000-000000000005', 'pkg-unrelated@example.com', now()),
  ('25000000-0000-0000-0000-000000000006', 'pkg-other-owner@example.com', now());

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update on t to authenticated, anon;
create function pg_temp.v(p_k text) returns text language sql stable as $$ select v from t where k = p_k $$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated, anon;
create function pg_temp.task(p_name text) returns uuid language sql stable security definer as $$
  select id from public.maintenance_tasks where owner_id = '25000000-0000-0000-0000-000000000001' and sled_id is null and name = p_name;
$$;
grant execute on function pg_temp.task(text) to authenticated, anon;
-- A package's active item for a task.
create function pg_temp.item(p_pkg text, p_task text) returns uuid language sql stable security definer as $$
  select id from public.maintenance_package_tasks
  where package_id = pg_temp.v(p_pkg)::uuid and task_id = pg_temp.task(p_task) and deleted_at is null;
$$;
grant execute on function pg_temp.item(text, text) to authenticated, anon;
-- The same, including a task in Recently Deleted.
create function pg_temp.any_item(p_pkg text, p_task text) returns uuid language sql stable security definer as $$
  select id from public.maintenance_package_tasks
  where package_id = pg_temp.v(p_pkg)::uuid and task_id = pg_temp.task(p_task);
$$;
grant execute on function pg_temp.any_item(text, text) to authenticated, anon;
-- A snowmobile's active board item for a library task (read as the database owner).
create function pg_temp.plan(p_sled text, p_task text) returns public.maintenance_plans language sql stable security definer as $$
  select * from public.maintenance_plans
  where sled_id = pg_temp.v(p_sled)::uuid and task_id = pg_temp.task(p_task) and deleted_at is null;
$$;
grant execute on function pg_temp.plan(text, text) to authenticated, anon;
create function pg_temp.board(p_sled text, p_task text) returns public.maintenance_board language sql stable security definer as $$
  select * from public.maintenance_board where sled_id = pg_temp.v(p_sled)::uuid and task_id = pg_temp.task(p_task);
$$;
grant execute on function pg_temp.board(text, text) to authenticated, anon;
create function pg_temp.active_plans(p_sled text) returns int language sql stable security definer as $$
  select count(*)::int from public.maintenance_plans where sled_id = pg_temp.v(p_sled)::uuid and deleted_at is null;
$$;
grant execute on function pg_temp.active_plans(text) to authenticated, anon;
-- Choices built from the preview, as the app does: new tasks are added with
-- p_start; the other outcomes get the given action.
create function pg_temp.choices(p_pkg text, p_sleds text[], p_start jsonb,
                                p_on_board text default 'skip', p_deleted text default 'skip', p_same text default 'skip')
returns jsonb language sql volatile as $$
  select jsonb_agg(jsonb_build_object(
    'sled_id', x.sled_id, 'package_task_id', x.package_task_id, 'item_version', x.item_version,
    'action', case x.outcome when 'new' then 'add' when 'on_board' then p_on_board when 'recently_deleted' then p_deleted else p_same end,
    'plan_id', case x.outcome when 'on_board' then x.plan_id when 'recently_deleted' then x.deleted_plan_id end,
    'plan_version', case x.outcome when 'on_board' then x.plan_version when 'recently_deleted' then x.deleted_plan_version end,
    'start', p_start))
  from public.preview_package_application(pg_temp.v(p_pkg)::uuid, array(select pg_temp.v(s)::uuid from unnest(p_sleds) s)) x;
$$;
grant execute on function pg_temp.choices(text, text[], jsonb, text, text, text) to authenticated, anon;
create function pg_temp.counts(p_result jsonb) returns text language sql immutable as $$
  select string_agg(format('%s/%s/%s/%s', r ->> 'added', r ->> 'updated', r ->> 'restored', r ->> 'skipped'), ' ' order by r ->> 'sled_id')
  from jsonb_array_elements(p_result) r;
$$;
grant execute on function pg_temp.counts(jsonb) to authenticated, anon;
create function pg_temp.audit_count(p_sled text, p_action text) returns int language sql stable security definer as $$
  select count(*)::int from public.audit_log
  where table_name = 'maintenance_plans' and sled_id = pg_temp.v(p_sled)::uuid and action = p_action
    and actor_id = '25000000-0000-0000-0000-000000000001' and occurred_at = now()
    and new_data ->> 'source_package_id' is not null;
$$;
grant execute on function pg_temp.audit_count(text, text) to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Schema: template settings on package items, identical to the board's
-- ---------------------------------------------------------------------------
create temporary table template_cols (c text primary key) on commit drop;
insert into template_cols values ('tracks'), ('interval_mi'), ('interval_hours'), ('interval_days'), ('season_due_month'),
  ('season_due_day'), ('season_kind'), ('replace_as_needed'), ('inspect_interval_mi'), ('inspect_interval_hours'),
  ('inspect_interval_days'), ('inspect_season_month'), ('inspect_season_day'), ('inspect_season_kind'), ('inspect_each_reading');

select is((select count(*)::int from template_cols tc
           join information_schema.columns a on a.table_schema = 'public' and a.table_name = 'maintenance_package_tasks' and a.column_name = tc.c
           join information_schema.columns b on b.table_schema = 'public' and b.table_name = 'maintenance_plans' and b.column_name = tc.c
           where (a.data_type, a.numeric_precision, a.numeric_scale, a.is_nullable, coalesce(a.column_default, ''))
                 is not distinct from (b.data_type, b.numeric_precision, b.numeric_scale, b.is_nullable, coalesce(b.column_default, ''))),
  15, 'package items have all 15 schedule settings with the board''s types, nullability and defaults');
select is((select count(*)::int from pg_constraint k
           where k.conrelid = 'public.maintenance_plans'::regclass and k.contype = 'c'
             and (select bool_and(a.attname in (select c from template_cols)) from pg_attribute a
                  where a.attrelid = k.conrelid and a.attnum = any (k.conkey))),
  11, 'the board has 11 check constraints on schedule settings');
select is((select count(*)::int from pg_constraint k
           where k.conrelid = 'public.maintenance_plans'::regclass and k.contype = 'c'
             and (select bool_and(a.attname in (select c from template_cols)) from pg_attribute a
                  where a.attrelid = k.conrelid and a.attnum = any (k.conkey))
             and not exists (select 1 from pg_constraint j
                             where j.conrelid = 'public.maintenance_package_tasks'::regclass and j.contype = 'c'
                               and pg_get_constraintdef(j.oid) = pg_get_constraintdef(k.oid))),
  0, 'every schedule check on the board exists identically on package items (same validation)');
select is((select string_agg(column_name::text, ',' order by column_name) from information_schema.columns
           where table_schema = 'public' and table_name = 'maintenance_plans' and column_name like 'source\_%'),
  'source_package_id,source_package_task_id,source_settings,source_synced_at', 'board items have the package link columns');
select is((select count(*)::int from pg_constraint where conrelid = 'public.maintenance_plans'::regclass and contype = 'f'
           and conname like '%source%'), 0, 'the package link has no foreign keys (purging a package never changes a board item)');
select is((select count(*)::int from unnest(array[
             'public.preview_package_application(uuid,uuid[],uuid[])', 'public.apply_maintenance_package(uuid,jsonb)',
             'public.preview_package_sync(uuid,uuid[])', 'public.sync_maintenance_package(uuid,jsonb)',
             'public.duplicate_maintenance_package(uuid,text)', 'public.copy_board_to_package(uuid,uuid,uuid[])',
             'public.package_link_status(uuid)']) f
           where has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')),
  7, 'the seven package functions are for signed-in users only');
select is((select count(*)::int from unnest(array[
             'private.package_apply_choices(uuid,jsonb,boolean)', 'private.package_preview(uuid,uuid[],uuid[])',
             'private.package_require_owner(uuid)', 'private.package_require_sleds(uuid[])']) f
           where has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')),
  0, 'the private package helpers cannot be called directly');
select is((select count(*)::int from pg_proc where proname in ('save_maintenance_entry', 'tg_audit', 'shared_sled_ids', 'sled_role')
           and pg_get_functiondef(oid) like '%source_package%'), 0,
  'Complete Package (save_maintenance_entry), the audit trigger and the sharing helpers are not changed');

-- ---------------------------------------------------------------------------
-- Fixtures: snowmobiles in two garages, one in Recently Deleted, 36 library tasks
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('25000000-0000-0000-0000-000000000001');
with g as (insert into public.garages (name) values ('Cabin') returning id) insert into t select 'garage2', id::text from g;
insert into t select 's1', public.create_sled('Polaris', 'RMK', 2024, 100, 5, null, null, current_date - 60)::text;
insert into t select 's2', public.create_sled('Ski-Doo', 'Summit', 2023, 400, 20, null, null, current_date - 60, pg_temp.v('garage2')::uuid)::text;
insert into t select 's3', public.create_sled('Arctic Cat', 'Alpha', 2022, 0, 0, null, null, current_date - 60)::text;
insert into t select 's4', public.create_sled('Lynx', 'Boondocker', 2024, 0, 0, null, null, current_date - 60)::text;
update public.sleds set deleted_at = now() where id = pg_temp.v('s3')::uuid;
insert into public.maintenance_tasks (name) select 'T' || lpad(n::text, 2, '0') from generate_series(1, 36) n;
-- A snowmobile-specific task whose name matches library task T08 (other letter case).
with x as (insert into public.maintenance_tasks (sled_id, name) values (pg_temp.v('s1')::uuid, 't08') returning id) insert into t select 'local_t08', id::text from x;
-- S1 already has T06 (with a starting point, paused, and a service record),
-- T07 in Recently Deleted, and the snowmobile-specific t08.
insert into public.maintenance_plans (sled_id, task_id, interval_mi, last_done_on, last_done_mi, replace_baseline_kind, paused)
  values (pg_temp.v('s1')::uuid, pg_temp.task('T06'), 100, current_date - 5, 90, 'known', true);
insert into public.maintenance_plans (sled_id, task_id, interval_days, last_done_on, replace_baseline_kind)
  values (pg_temp.v('s1')::uuid, pg_temp.task('T07'), 30, current_date - 3, 'known');
update public.maintenance_plans set deleted_at = now() where sled_id = pg_temp.v('s1')::uuid and task_id = pg_temp.task('T07');
insert into public.maintenance_plans (sled_id, task_id, interval_mi) values (pg_temp.v('s1')::uuid, pg_temp.v('local_t08')::uuid, 500);
select public.save_maintenance_entry(p_idempotency_key => gen_random_uuid(), p_sled_id => pg_temp.v('s1')::uuid,
  p_performed_on => current_date - 2, p_title => 'T06', p_reading => '{"odometer_mi": 100}'::jsonb,
  p_tasks => jsonb_build_array(jsonb_build_object('task_id', pg_temp.task('T06'), 'task_name', 'T06')));
insert into t select 's1_entries', count(*)::text from public.maintenance_entries where sled_id = pg_temp.v('s1')::uuid;

-- ---------------------------------------------------------------------------
-- Building a package: 35 tasks, configured with the board's settings
-- ---------------------------------------------------------------------------
with p as (insert into public.maintenance_packages (name) values ('Pre-season') returning id) insert into t select 'p', id::text from p;
insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position)
  select pg_temp.v('p')::uuid, '25000000-0000-0000-0000-000000000001', pg_temp.task('T' || lpad(n::text, 2, '0')), n
  from generate_series(1, 35) n;
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.v('p')::uuid
           and tracks = 'replacement' and interval_mi is null and interval_days is null and not replace_as_needed
           and not inspect_each_reading and settings_updated_at = now()),
  35, 'new package items start unscheduled (tracks replacement), so plain checklists keep working');
insert into t select 'p_t10_settings_at', settings_updated_at::text from public.maintenance_package_tasks where id = pg_temp.item('p', 'T10');

select lives_ok($$
  update public.maintenance_package_tasks set interval_mi = 2500, interval_days = 365 where id = pg_temp.item('p', 'T01');
  update public.maintenance_package_tasks set tracks = 'inspection', inspect_each_reading = true where id = pg_temp.item('p', 'T02');
  update public.maintenance_package_tasks set tracks = 'both', interval_hours = 50, inspect_interval_days = 30 where id = pg_temp.item('p', 'T03');
  update public.maintenance_package_tasks set season_due_month = 11, season_due_day = 1, season_kind = 'preseason' where id = pg_temp.item('p', 'T04');
  update public.maintenance_package_tasks set tracks = 'both', replace_as_needed = true, inspect_season_month = 4,
    inspect_season_day = 15, inspect_season_kind = 'postseason' where id = pg_temp.item('p', 'T05');
  update public.maintenance_package_tasks set interval_mi = 200 where id = pg_temp.item('p', 'T06');
$$, 'the owner configures replacement, inspection, engine-hour, seasonal, as-needed and Every Mileage Update settings');
select throws_ok($$ update public.maintenance_package_tasks set interval_mi = 0 where id = pg_temp.item('p', 'T10') $$,
  '23514', null, 'the board''s rules apply: an interval must be more than 0');
select throws_ok($$ update public.maintenance_package_tasks set season_due_month = 2, season_due_day = 30 where id = pg_temp.item('p', 'T10') $$,
  '23514', null, 'the board''s rules apply: the season date must exist');
select throws_ok($$ update public.maintenance_package_tasks set inspect_interval_days = 3651 where id = pg_temp.item('p', 'T10') $$,
  '23514', null, 'the board''s rules apply: at most 10 years');
select throws_ok($$ update public.maintenance_package_tasks set tracks = 'sometimes' where id = pg_temp.item('p', 'T10') $$,
  '23514', null, 'the board''s rules apply: tracks is replacement, inspection or both');
update public.maintenance_package_tasks set position = 99 where id = pg_temp.item('p', 'T10');
select is((select settings_updated_at::text from public.maintenance_package_tasks where id = pg_temp.item('p', 'T10')),
  pg_temp.v('p_t10_settings_at'), 'reordering does not count as a settings change');
update public.maintenance_package_tasks set position = 10 where id = pg_temp.item('p', 'T10');
update public.maintenance_package_tasks set settings_updated_at = '2000-01-01' where id = pg_temp.item('p', 'T10');
select is((select settings_updated_at::text from public.maintenance_package_tasks where id = pg_temp.item('p', 'T10')),
  pg_temp.v('p_t10_settings_at'), 'settings_updated_at cannot be set directly (the trigger keeps it)');

-- The 200-task limit (a separate package of 201 tasks).
insert into public.maintenance_tasks (name) select 'L' || lpad(n::text, 3, '0') from generate_series(1, 201) n;
with p as (insert into public.maintenance_packages (name) values ('Big') returning id) insert into t select 'big', id::text from p;
select lives_ok($$
  insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position)
  select pg_temp.v('big')::uuid, '25000000-0000-0000-0000-000000000001', t.id, row_number() over (order by t.name)
  from public.maintenance_tasks t where t.name like 'L%' and t.name <> 'L201'
$$, 'a package can hold 200 tasks');
select throws_ok($$
  insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position)
  select pg_temp.v('big')::uuid, '25000000-0000-0000-0000-000000000001', t.id, 201 from public.maintenance_tasks t where t.name = 'L201'
$$, '23514', 'A package can hold up to 200 tasks.', 'and no more');
-- The limit applies whenever a task becomes active: restoring counts too.
update public.maintenance_package_tasks set deleted_at = now() - interval '1 minute' where id = pg_temp.any_item('big', 'L001');
select lives_ok($$
  insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position)
  select pg_temp.v('big')::uuid, '25000000-0000-0000-0000-000000000001', t.id, 201 from public.maintenance_tasks t where t.name = 'L201'
$$, 'with one task in Recently Deleted, another can be added (200 again)');
select throws_ok($$ update public.maintenance_package_tasks set deleted_at = null where id = pg_temp.any_item('big', 'L001') $$,
  '23514', 'A package can hold up to 200 tasks.', 'restoring a deleted task into a full package is refused');
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.v('big')::uuid and deleted_at is null), 200,
  'the package still has 200 active tasks');
update public.maintenance_package_tasks set deleted_at = now() - interval '2 minutes' where id = pg_temp.any_item('big', 'L201');
select lives_ok($$ update public.maintenance_package_tasks set deleted_at = null where id = pg_temp.any_item('big', 'L001') $$,
  'restoring is allowed once there is room (199 -> 200)');
select lives_ok($$ update public.maintenance_package_tasks set position = position where id = pg_temp.any_item('big', 'L002') $$,
  'editing a task of a full package is not limited');
-- Restoring a whole package counts its tasks too: a task restored on its own
-- while the package was in Recently Deleted can't take it past 200.
update public.maintenance_packages set deleted_at = now() where id = pg_temp.v('big')::uuid;
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.v('big')::uuid and deleted_at is null), 0,
  'deleting the package moves its 200 tasks to Recently Deleted');
update public.maintenance_package_tasks set deleted_at = null where id = pg_temp.any_item('big', 'L201');
select throws_ok($$ update public.maintenance_packages set deleted_at = null where id = pg_temp.v('big')::uuid $$,
  '23514', 'A package can hold up to 200 tasks.', 'restoring a package whose tasks would exceed 200 is refused');
update public.maintenance_package_tasks set deleted_at = now() where id = pg_temp.any_item('big', 'L201');
-- Deletion times are set by the database (and fixed within this test's single
-- transaction), so L201 would share the package's. As the table owner, move
-- it earlier, as on a real device, so the package restore doesn't include it.
reset role;
alter table public.maintenance_package_tasks disable trigger guard;
update public.maintenance_package_tasks set deleted_at = now() - interval '3 minutes' where id = pg_temp.any_item('big', 'L201');
alter table public.maintenance_package_tasks enable trigger guard;
select pg_temp.as_user('25000000-0000-0000-0000-000000000001');
select lives_ok($$ update public.maintenance_packages set deleted_at = null where id = pg_temp.v('big')::uuid $$,
  'and allowed once it fits');
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.v('big')::uuid and deleted_at is null), 200,
  'the restored package has its 200 tasks');
select is((select format('%s|%s', p.prosecdef, array_to_string(p.proconfig, ',')) from pg_proc p
           where p.oid = 'private.tg_package_tasks_settings()'::regprocedure), 't|search_path=""',
  'the limit trigger locks and counts regardless of row-level security (security definer, empty search path)');

-- ---------------------------------------------------------------------------
-- Preview
-- ---------------------------------------------------------------------------
select is((select string_agg(outcome || '=' || n, ' ' order by outcome) from (
             select outcome, count(*) n from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid]) group by outcome) x),
  'new=32 on_board=1 recently_deleted=1 same_name=1', 'preview on S1: 32 new, T06 on the board, T07 in Recently Deleted, T08 same name');
select is((select count(*)::int from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s2')::uuid]) where outcome = 'new'),
  35, 'preview on S2 (another garage): all 35 new');
select is((select proposed_settings ->> 'interval_mi' || '/' || (proposed_settings ->> 'interval_days') || '/' || (proposed_settings ->> 'tracks')
           from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid]) where task_name = 'T01'),
  '2500.0/365/replacement', 'the preview shows the package settings');
select is((select format('%s|%s|%s', plan_id is not null, plan_settings ->> 'interval_mi', plan_customized is null)
           from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid]) where task_name = 'T06'),
  't|100.0|t', 'the preview shows the existing item''s settings (not from a package: no customized flag)');
select is((select format('%s|%s', deleted_plan_settings ->> 'interval_days', deleted_at is not null)
           from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid]) where task_name = 'T07'),
  '30|t', 'and the Recently Deleted item''s previous settings');
select is((select same_name_task_name from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid]) where task_name = 'T08'),
  't08', 'and the same-name task (any letter case)');
select is((select count(*)::int from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid],
                                                                       array[pg_temp.item('p', 'T01'), pg_temp.item('p', 'T02')])),
  2, 'the preview can be limited to selected tasks');
select is(pg_temp.active_plans('s1'), 2, 'a preview saves nothing');

-- ---------------------------------------------------------------------------
-- All or nothing
-- ---------------------------------------------------------------------------
select throws_ok($$
  select public.apply_maintenance_package(pg_temp.v('p')::uuid,
    (select jsonb_agg(case when c ->> 'package_task_id' = pg_temp.item('p', 'T35')::text
                           then c || '{"start": {"replace": {"kind": "known", "on": "2999-01-01"}}}' else c end)
     from jsonb_array_elements(pg_temp.choices('p', array['s4'], '{"replace": {"kind": "tracking", "on": null}}'::jsonb)) c))
$$, '22023', 'The last-done date cannot be in the future.', 'one invalid choice (a starting point in the future) refuses the whole request');
select is(pg_temp.active_plans('s4'), 0, 'nothing was added to the snowmobile');

-- ---------------------------------------------------------------------------
-- Apply to two snowmobiles in different garages, with bulk starting points
-- and overrides
-- ---------------------------------------------------------------------------
-- S1: "Start tracking now" for everything (today, S1's 100 mi and 5 h).
-- S2: unknown for everything except T01 (known: 30 days ago at 50 mi) and T02 (tracking, S2's 400 mi).
insert into t select 'apply1', jsonb_agg(to_jsonb(r))::text from public.apply_maintenance_package(pg_temp.v('p')::uuid,
  pg_temp.choices('p', array['s1'], jsonb_build_object(
    'replace', jsonb_build_object('kind', 'tracking', 'on', current_date, 'mi', 100, 'hours', 5),
    'inspect', jsonb_build_object('kind', 'tracking', 'on', current_date, 'mi', 100, 'hours', 5)))
  || (select jsonb_agg(case c ->> 'package_task_id'
                         when pg_temp.item('p', 'T01')::text then c || jsonb_build_object('start', jsonb_build_object('replace',
                           jsonb_build_object('kind', 'known', 'on', current_date - 30, 'mi', 50)))
                         when pg_temp.item('p', 'T02')::text then c || jsonb_build_object('start', jsonb_build_object('inspect',
                           jsonb_build_object('kind', 'tracking', 'on', current_date, 'mi', 400, 'hours', 20)))
                         else c end)
      from jsonb_array_elements(pg_temp.choices('p', array['s2'], '{"replace": {"kind": "unknown"}, "inspect": {"kind": "unknown"}}'::jsonb)) c)) r;
select is(pg_temp.counts(pg_temp.v('apply1')::jsonb),
  (select string_agg(x, ' ' order by k) from (values (pg_temp.v('s1'), '32/0/0/3'), (pg_temp.v('s2'), '35/0/0/0')) v(k, x)),
  'one step: S1 32 added and 3 skipped (on the board, Recently Deleted and same name are skipped by default); S2 35 added');
select is(pg_temp.active_plans('s1'), 2 + 32, 'S1 has its 2 items and the 32 new ones');
select is(pg_temp.active_plans('s2'), 35, 'S2 has all 35');
select is((select format('%s|%s|%s|%s|%s|%s|%s', tracks, interval_mi, interval_days, last_done_on = current_date, last_done_mi,
                         replace_baseline_kind, inspect_baseline_kind is null) from pg_temp.plan('s1', 'T01')),
  'replacement|2500.0|365|t|100.0|tracking|t', 'S1 T01: the package settings and "Start tracking now" (replacement only)');
select is((select format('%s|%s|%s|%s|%s', tracks, inspect_each_reading, last_done_on is null, inspect_baseline_mi, inspect_baseline_kind)
           from pg_temp.plan('s1', 'T02')),
  'inspection|t|t|100.0|tracking', 'S1 T02: inspection only, Every Mileage Update; only the inspection starting point');
select is((select format('%s|%s|%s|%s|%s', tracks, interval_hours, inspect_interval_days, last_done_hours, inspect_baseline_hours)
           from pg_temp.plan('s1', 'T03')),
  'both|50.0|30|5.0|5.0', 'S1 T03: both schedules and both starting points');
select is((select format('%s/%s %s', season_due_month, season_due_day, season_kind) from pg_temp.plan('s1', 'T04')),
  '11/1 preseason', 'S1 T04: seasonal (pre-season, by Nov 1)');
select is((select format('%s|%s|%s/%s %s', replace_as_needed, interval_mi is null, inspect_season_month, inspect_season_day, inspect_season_kind)
           from pg_temp.plan('s1', 'T05')),
  't|t|4/15 postseason', 'S1 T05: replace as needed with a post-season check');
select is((select format('%s|%s|%s|%s', paused, notes is null, inspect_baseline_at is not null, created_by)
           from pg_temp.plan('s1', 'T03')),
  'f|t|t|25000000-0000-0000-0000-000000000001', 'applied items are ordinary board items (not paused, no notes, created by the owner)');
select is((select format('%s|%s|%s|%s', source_package_id = pg_temp.v('p')::uuid, source_package_task_id = pg_temp.item('p', 'T01'),
                         source_settings = (select proposed_settings from public.preview_package_application(pg_temp.v('p')::uuid,
                           array[pg_temp.v('s2')::uuid]) where task_name = 'T01'), source_synced_at = now())
           from pg_temp.plan('s1', 'T01')),
  't|t|t|t', 'each applied item records its package, package task and the settings applied');
select is((select format('%s|%s|%s', last_done_on = current_date - 30, last_done_mi, replace_baseline_kind) from pg_temp.plan('s2', 'T01')),
  't|50.0|known', 'S2 T01: the per-task override (known: 30 days ago at 50 mi)');
select is((select format('%s|%s', inspect_baseline_mi, inspect_baseline_kind) from pg_temp.plan('s2', 'T02')),
  '400.0|tracking', 'S2 T02: "Start tracking now" with S2''s own mileage');
select is((select format('%s|%s|%s', last_done_on is null, inspect_baseline_on is null, replace_baseline_kind is null) from pg_temp.plan('s2', 'T03')),
  't|t|t', 'S2 T03: unknown starting points store none');
select is((select format('%s|%s|%s', interval_mi, paused, source_package_id is null) from pg_temp.plan('s1', 'T06')),
  '100.0|t|t', 'S1 T06 (already on the board) is unchanged by default');
select is((select count(*)::int from public.maintenance_plans where sled_id = pg_temp.v('s1')::uuid and task_id = pg_temp.task('T07') and deleted_at is null),
  0, 'S1 T07 stays in Recently Deleted by default');
select is((select count(*)::int from public.maintenance_plans where sled_id = pg_temp.v('s1')::uuid and task_id = pg_temp.task('T08')),
  0, 'S1 T08 is not added next to the same-name task by default');
select is((select format('%s|%s', due_mi, status) from pg_temp.board('s1', 'T01')), '2600.0|good',
  'the board calculates due status from the applied settings and starting point (due at 2,600 mi)');
select is(pg_temp.audit_count('s1', 'insert'), 32, 'the audit history has one entry per added item, by the owner');
select is((select string_agg(distinct category, ',') from public.audit_log where table_name = 'maintenance_plans' and sled_id = pg_temp.v('s2')::uuid
           and occurred_at = now()), 'maintenance', 'in the snowmobile''s maintenance history');

-- ---------------------------------------------------------------------------
-- Duplicates on a second application: update, restore (previous / package),
-- add next to a same-name task
-- ---------------------------------------------------------------------------
select is((select string_agg(outcome || '=' || n, ' ' order by outcome) from (
             select outcome, count(*) n from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid]) group by outcome) x),
  'on_board=33 recently_deleted=1 same_name=1', 'applying again: everything is detected as a duplicate');
select is((select bool_and(plan_customized = false) from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid])
           where plan_source_package_id = pg_temp.v('p')::uuid), true, 'items from this package are not customized yet');
select throws_ok($$
  select public.apply_maintenance_package(pg_temp.v('p')::uuid, jsonb_build_array(jsonb_build_object(
    'sled_id', pg_temp.v('s1'), 'package_task_id', pg_temp.item('p', 'T01'), 'action', 'add')))
$$, 'PT409', 'The board or the package changed since the preview. Review it again.', 'adding a task already on the board is refused (stale preview)');
select throws_ok($$
  select public.apply_maintenance_package(pg_temp.v('p')::uuid, jsonb_build_array(
    jsonb_build_object('sled_id', pg_temp.v('s1'), 'package_task_id', pg_temp.item('p', 'T09'), 'action', 'skip'),
    jsonb_build_object('sled_id', pg_temp.v('s1'), 'package_task_id', pg_temp.item('p', 'T09'), 'action', 'skip')))
$$, '22023', 'Each task can be chosen once per snowmobile.', 'a task can be chosen once per snowmobile');
select throws_ok($$
  select public.apply_maintenance_package(pg_temp.v('p')::uuid, jsonb_build_array(jsonb_build_object(
    'sled_id', pg_temp.v('s1'), 'package_task_id', pg_temp.item('p', 'T09'), 'action', 'replace_everything')))
$$, '22023', null, 'unknown actions are refused');

-- The other device changes T09 between preview and apply.
insert into t select 'stale', pg_temp.choices('p', array['s1'], null, 'update', 'skip', 'skip')::text;
update public.maintenance_plans set interval_mi = 999 where id = (pg_temp.plan('s1', 'T09')).id;
select throws_ok($$ select public.apply_maintenance_package(pg_temp.v('p')::uuid, pg_temp.v('stale')::jsonb) $$,
  'PT409', 'The board or the package changed since the preview. Review it again.', 'a stale preview is refused');
select is((select format('%s|%s', (pg_temp.plan('s1', 'T06')).interval_mi, (pg_temp.plan('s1', 'T09')).interval_mi)), '100.0|999.0',
  'and nothing in it was saved');
-- The package itself changes between preview and apply.
insert into t select 'stale_pkg', pg_temp.choices('p', array['s4'], null)::text;
update public.maintenance_package_tasks set interval_mi = 2400 where id = pg_temp.item('p', 'T01');
select throws_ok($$ select public.apply_maintenance_package(pg_temp.v('p')::uuid, pg_temp.v('stale_pkg')::jsonb) $$,
  'PT409', 'The board or the package changed since the preview. Review it again.',
  'a package edited since the preview is refused (the preview showed other settings)');
select is(pg_temp.active_plans('s4'), 0, 'and nothing was added');
update public.maintenance_package_tasks set interval_mi = 2500 where id = pg_temp.item('p', 'T01');

insert into t select 'apply2', jsonb_agg(to_jsonb(r))::text from public.apply_maintenance_package(pg_temp.v('p')::uuid,
  (select jsonb_agg(c) from jsonb_array_elements(pg_temp.choices('p', array['s1'], null, 'skip', 'restore_previous', 'add')) c
   where c ->> 'action' <> 'skip')
  || (select jsonb_agg(c || '{"action": "update"}') from jsonb_array_elements(pg_temp.choices('p', array['s1'], null)) c
      where c ->> 'package_task_id' = pg_temp.item('p', 'T06')::text)) r;
select is(pg_temp.counts(pg_temp.v('apply2')::jsonb), '1/1/1/0', 'selected duplicates: T08 added, T06 updated, T07 restored');
select is((select format('%s|%s|%s|%s|%s|%s', interval_mi, last_done_mi, replace_baseline_kind, paused, source_package_id = pg_temp.v('p')::uuid,
                         (select count(*) from public.maintenance_entries where sled_id = pg_temp.v('s1')::uuid)::text = pg_temp.v('s1_entries'))
           from pg_temp.plan('s1', 'T06')),
  '200.0|90.0|known|t|t|t', 'updating T06: the package settings; its starting point, pause and service history are kept');
select is((select last_done_source from pg_temp.board('s1', 'T06')), 'service', 'T06''s service record still counts on the board');
select is((select format('%s|%s|%s|%s', interval_days, last_done_on = current_date - 3, source_package_id = pg_temp.v('p')::uuid,
                         private.package_template(to_jsonb(p)) is distinct from source_settings)
           from pg_temp.plan('s1', 'T07') p),
  '30|t|t|t', 'restoring T07 with its previous settings: kept, linked to the package and shown as customized');
select is((select count(*)::int from public.maintenance_plans where sled_id = pg_temp.v('s1')::uuid and deleted_at is null
           and task_id in (pg_temp.task('T08'), pg_temp.v('local_t08')::uuid)), 2, 'T08 is added next to the same-name task when chosen');

-- Restore with the package settings (S2 T05 removed first).
update public.maintenance_plans set deleted_at = now() where id = (pg_temp.plan('s2', 'T05')).id;
insert into t select 'apply3', jsonb_agg(to_jsonb(r))::text from public.apply_maintenance_package(pg_temp.v('p')::uuid,
  (select jsonb_agg(c) from jsonb_array_elements(pg_temp.choices('p', array['s2'], null, 'skip', 'restore_package')) c
   where c ->> 'action' <> 'skip')) r;
select is(pg_temp.counts(pg_temp.v('apply3')::jsonb), '0/0/1/0', 'S2 T05 restored with the package settings');
select is((select format('%s|%s|%s', replace_as_needed, inspect_season_kind, source_settings = private.package_template(to_jsonb(p)))
           from pg_temp.plan('s2', 'T05') p), 't|postseason|t', 'with the package settings, not customized');
select is((select count(*)::int from public.maintenance_plans where sled_id = pg_temp.v('s2')::uuid and task_id = pg_temp.task('T05')),
  1, 'restored, not duplicated: the same board item comes back with its history');

-- ---------------------------------------------------------------------------
-- Permissions: owner only
-- ---------------------------------------------------------------------------
reset role;
insert into public.sled_shares (sled_id, user_id, role) values
  (pg_temp.v('s1')::uuid, '25000000-0000-0000-0000-000000000002', 'editor'),
  (pg_temp.v('s1')::uuid, '25000000-0000-0000-0000-000000000003', 'mechanic'),
  (pg_temp.v('s1')::uuid, '25000000-0000-0000-0000-000000000004', 'viewer');
set local role authenticated;
select pg_temp.as_user('25000000-0000-0000-0000-000000000006');
insert into t select 'xsled', public.create_sled('Yamaha', 'Sidewinder', 2024, 0, 0)::text;

select pg_temp.as_user('25000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.maintenance_packages where id = pg_temp.v('p')::uuid), 0, 'an editor cannot see the owner''s package');
select throws_ok($$ select * from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid]) $$,
  '42501', 'Package not found.', 'an editor cannot preview the owner''s package');
select throws_ok($$ select public.apply_maintenance_package(pg_temp.v('p')::uuid, pg_temp.v('stale')::jsonb) $$,
  '42501', 'Package not found.', 'an editor cannot apply it');
select throws_ok($$ select public.sync_maintenance_package(pg_temp.v('p')::uuid, '[]'::jsonb) $$,
  '42501', 'Package not found.', 'or synchronize it');
with p as (insert into public.maintenance_packages (name) values ('Editor''s own') returning id) insert into t select 'epkg', id::text from p;
select throws_ok($$ select * from public.preview_package_application(pg_temp.v('epkg')::uuid, array[pg_temp.v('s1')::uuid]) $$,
  '42501', 'Only the owner can apply packages to a snowmobile, and only to snowmobiles not in Recently Deleted.',
  'an editor cannot apply even their own package to a snowmobile they edit');
select throws_ok($$ select * from public.copy_board_to_package(pg_temp.v('epkg')::uuid, pg_temp.v('s1')::uuid, array[(pg_temp.plan('s1', 'T01')).id]) $$,
  '42501', null, 'or copy the owner''s board into their package');
select lives_ok($$ update public.maintenance_plans set interval_mi = 2000 where id = (pg_temp.plan('s1', 'T01')).id $$,
  'an editor can still edit a package-sourced board item individually (existing permission)');
select throws_ok($$ update public.maintenance_plans set source_settings = '{}' where id = (pg_temp.plan('s1', 'T01')).id $$,
  '42501', 'Package links are set only by applying or synchronizing a package.', 'but not its package link');
select is((select format('%s|%s|%s|%s', package_name is null, link_status is null, customized, out_of_date is null)
           from public.package_link_status(pg_temp.v('s1')::uuid) where plan_id = (pg_temp.plan('s1', 'T01')).id),
  't|t|t|t', 'the editor sees only that the item is customized, never the private package name or status');

select pg_temp.as_user('25000000-0000-0000-0000-000000000003');
select throws_ok($$ select * from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid]) $$,
  '42501', 'Package not found.', 'a mechanic cannot preview');
select throws_ok($$ select public.apply_maintenance_package(pg_temp.v('p')::uuid, pg_temp.v('stale')::jsonb) $$,
  '42501', 'Package not found.', 'or apply');
select pg_temp.as_user('25000000-0000-0000-0000-000000000004');
select throws_ok($$ select * from public.preview_package_sync(pg_temp.v('p')::uuid) $$,
  '42501', 'Package not found.', 'a viewer cannot preview a synchronization');
select throws_ok($$ select public.duplicate_maintenance_package(pg_temp.v('p')::uuid, 'Mine now') $$,
  '42501', 'Package not found.', 'or duplicate the package');
select pg_temp.as_user('25000000-0000-0000-0000-000000000005');
select throws_ok($$ select public.apply_maintenance_package(pg_temp.v('p')::uuid, pg_temp.v('stale')::jsonb) $$,
  '42501', 'Package not found.', 'an unrelated user cannot apply');
select is((select count(*)::int from public.package_link_status(pg_temp.v('s1')::uuid)), 0, 'or see anything about the board');

select pg_temp.as_user('25000000-0000-0000-0000-000000000001');
select throws_ok($$ select * from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('xsled')::uuid]) $$,
  '42501', null, 'the owner cannot apply to another owner''s snowmobile');
select throws_ok($$ select * from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s3')::uuid]) $$,
  '42501', null, 'or to a snowmobile in Recently Deleted');
select throws_ok($$ select * from public.preview_package_application(pg_temp.v('p')::uuid, array(select gen_random_uuid() from generate_series(1, 51))) $$,
  '22023', 'Choose up to 50 snowmobiles at a time.', 'at most 50 snowmobiles at a time');
select throws_ok($$ select public.apply_maintenance_package(pg_temp.v('p')::uuid, '[]'::jsonb) $$,
  '22023', 'Choose at least one task.', 'at least one task');
select throws_ok($$ update public.maintenance_plans set source_package_id = null, source_package_task_id = null, source_settings = null,
                    source_synced_at = null where id = (pg_temp.plan('s2', 'T01')).id $$,
  '42501', 'Package links are set only by applying or synchronizing a package.', 'even the owner cannot change a package link directly');
select throws_ok($$ insert into public.maintenance_plans (sled_id, task_id, source_package_id, source_package_task_id, source_settings, source_synced_at)
                    values (pg_temp.v('s4')::uuid, pg_temp.task('T36'), pg_temp.v('p')::uuid, pg_temp.item('p', 'T01'), '{}', now()) $$,
  '42501', 'Package links are set only by applying or synchronizing a package.', 'or create one');
select is((select format('%s|%s|%s|%s', package_name, link_status, customized, out_of_date)
           from public.package_link_status(pg_temp.v('s1')::uuid) where plan_id = (pg_temp.plan('s1', 'T01')).id),
  'Pre-season|in_package|t|f', 'the owner''s task details: from Pre-season, changed on this snowmobile');
set local role anon;
select throws_ok($$ select * from public.preview_package_application(pg_temp.v('p')::uuid, array[pg_temp.v('s1')::uuid]) $$,
  '42501', null, 'visitors cannot call the package functions');
set local role authenticated;

-- ---------------------------------------------------------------------------
-- Synchronization
-- ---------------------------------------------------------------------------
-- The package changes: T01 every 3,000 mi, T04 post-season, T36 added, T09 removed.
update public.maintenance_package_tasks set interval_mi = 3000 where id = pg_temp.item('p', 'T01');
update public.maintenance_package_tasks set season_kind = 'postseason', season_due_month = 4, season_due_day = 30 where id = pg_temp.item('p', 'T04');
insert into t select 'p_t09', pg_temp.item('p', 'T09')::text;
update public.maintenance_package_tasks set deleted_at = now() where id = pg_temp.item('p', 'T09');
insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position, interval_hours)
  values (pg_temp.v('p')::uuid, '25000000-0000-0000-0000-000000000001', pg_temp.task('T36'), 36, 25);
-- now() never moves in this transaction: date the earlier applications a day back,
-- as they would be in use, so T36 counts as added since the last synchronization.
reset role;
update public.maintenance_plans set source_synced_at = source_synced_at - interval '1 day' where source_package_id = pg_temp.v('p')::uuid;
set local role authenticated;

create temporary table sp on commit drop as
  select * from public.preview_package_sync(pg_temp.v('p')::uuid);
grant select on sp to authenticated;
select is((select string_agg(distinct sled_id::text, ',' order by sled_id::text) from sp),
  (select string_agg(x, ',' order by x) from unnest(array[pg_temp.v('s1'), pg_temp.v('s2')]) x),
  'by default the snowmobiles set up from the package are reviewed (S1 and S2, not S4)');
select is((select format('%s|%s|%s', status, customized, proposed_settings ->> 'interval_mi') from sp
           where kind = 'linked' and sled_id = pg_temp.v('s2')::uuid and task_name = 'T01'),
  'out_of_date|f|3000.0', 'S2 T01: out of date, not customized; proposed 3,000 mi');
select is((select format('%s|%s|%s|%s', status, customized, current_settings ->> 'interval_mi', applied_settings ->> 'interval_mi') from sp
           where kind = 'linked' and sled_id = pg_temp.v('s1')::uuid and task_name = 'T01'),
  'out_of_date|t|2000.0|2500.0', 'S1 T01: out of date and customized (2,000 on the snowmobile, 2,500 applied)');
select is((select count(*)::int from sp where kind = 'linked' and status = 'in_sync' and sled_id = pg_temp.v('s2')::uuid),
  32, 'S2: the other 32 items are in sync');
select is((select status from sp where kind = 'linked' and sled_id = pg_temp.v('s1')::uuid and task_name = 'T09'),
  'not_in_package', 'S1 T09: no longer in the package');
select is((select string_agg(format('%s:%s:%s', task_name, outcome, newly_added), ',' order by sled_id) from sp where kind = 'addition'),
  'T36:new:t,T36:new:t', 'the newly added package task T36 is offered as an addition on both snowmobiles');
select is((select count(*)::int from sp where kind = 'addition' and task_name = 'T06'), 0,
  'items already linked to the package are never offered again');

insert into t select 'sync1', jsonb_agg(to_jsonb(r))::text from public.sync_maintenance_package(pg_temp.v('p')::uuid, (
  select jsonb_agg(case when kind = 'linked'
                     then jsonb_build_object('sled_id', sled_id, 'action', 'sync', 'plan_id', plan_id, 'plan_version', plan_version,
                                             'item_version', item_version)
                     else jsonb_build_object('sled_id', sled_id, 'package_task_id', package_task_id, 'item_version', item_version, 'action', 'add',
                       'start', jsonb_build_object('replace', jsonb_build_object('kind', 'tracking', 'on', current_date,
                         'mi', case when sled_id = pg_temp.v('s1')::uuid then 100 else 400 end,
                         'hours', case when sled_id = pg_temp.v('s1')::uuid then 5 else 20 end))) end)
  from sp
  where (kind = 'linked' and status = 'out_of_date' and not customized) or kind = 'addition')) r;
select is(pg_temp.counts(pg_temp.v('sync1')::jsonb),
  (select string_agg(x, ' ' order by k) from (values (pg_temp.v('s1'), '1/1/0/0'), (pg_temp.v('s2'), '1/2/0/0')) v(k, x)),
  'selected: S1 T04 and T36; S2 T01, T04 and T36 (customized S1 T01 left out by default)');
select is((select format('%s|%s|%s|%s|%s', interval_mi, interval_days, last_done_mi, replace_baseline_kind, source_settings ->> 'interval_mi')
           from pg_temp.plan('s2', 'T01')),
  '3000.0|365|50.0|known|3000.0', 'S2 T01 synchronized: new settings, starting point kept');
select is((select due_mi from pg_temp.board('s2', 'T01')), 3050.0::numeric, 'and its due status is recalculated (50 + 3,000 mi)');
select is((select interval_mi from pg_temp.plan('s1', 'T01')), 2000.0::numeric, 'the customized S1 T01 is not changed');
select is((select format('%s/%s %s', season_due_month, season_due_day, season_kind) from pg_temp.plan('s1', 'T04')),
  '4/30 postseason', 'S1 T04 synchronized');
select is((select format('%s|%s|%s', interval_hours, last_done_hours, source_package_task_id is not null) from pg_temp.plan('s2', 'T36')),
  '25.0|20.0|t', 'the newly added T36 is on S2 with its starting point and link');
select is((select count(*)::int from public.maintenance_plans where sled_id = pg_temp.v('s1')::uuid and task_id = pg_temp.task('T09') and deleted_at is null),
  1, 'S1 T09 (removed from the package) is never deleted');
select is((select count(*)::text from public.maintenance_entries where sled_id = pg_temp.v('s1')::uuid), pg_temp.v('s1_entries'),
  'synchronizing never touches service records');
select is((select count(*)::int from public.audit_log where table_name = 'maintenance_plans' and action = 'update'
           and record_id = (pg_temp.plan('s2', 'T01')).id and changed_fields @> array['interval_mi', 'source_settings']
           and actor_id = '25000000-0000-0000-0000-000000000001'),
  1, 'each synchronized change is in the audit history (changed fields, by the owner)');
select is((select format('%s|%s', link_status, out_of_date) from public.package_link_status(pg_temp.v('s2')::uuid)
           where plan_id = (pg_temp.plan('s2', 'T01')).id), 'in_package|f', 'S2 T01 is now up to date');

select throws_ok($$ select public.sync_maintenance_package(pg_temp.v('p')::uuid, jsonb_build_array(jsonb_build_object(
    'sled_id', pg_temp.v('s1'), 'action', 'sync', 'plan_id', (pg_temp.plan('s1', 'T09')).id, 'plan_version', (pg_temp.plan('s1', 'T09')).version))) $$,
  'PT409', null, 'a task no longer in the package cannot be synchronized');
select throws_ok($$ select public.sync_maintenance_package(pg_temp.v('p')::uuid, jsonb_build_array(jsonb_build_object(
    'sled_id', pg_temp.v('s1'), 'action', 'sync', 'plan_id', (pg_temp.plan('s1', 'T01')).id, 'plan_version', (pg_temp.plan('s1', 'T01')).version - 1))) $$,
  'PT409', null, 'a stale synchronization is refused');
select throws_ok($$ select public.sync_maintenance_package(pg_temp.v('p')::uuid, jsonb_build_array(jsonb_build_object(
    'sled_id', pg_temp.v('s1'), 'action', 'sync', 'plan_id', (select id from public.maintenance_plans where task_id = pg_temp.v('local_t08')::uuid),
    'plan_version', 1))) $$,
  'PT409', null, 'an item not from this package cannot be synchronized');
select throws_ok($$ select public.apply_maintenance_package(pg_temp.v('p')::uuid, jsonb_build_array(jsonb_build_object(
    'sled_id', pg_temp.v('s1'), 'action', 'sync', 'plan_id', (pg_temp.plan('s1', 'T01')).id, 'plan_version', (pg_temp.plan('s1', 'T01')).version))) $$,
  '22023', null, 'applying never synchronizes');
-- The owner explicitly selects the customized item.
select is((select pg_temp.counts(jsonb_agg(to_jsonb(r))) from public.sync_maintenance_package(pg_temp.v('p')::uuid, jsonb_build_array(jsonb_build_object(
    'sled_id', pg_temp.v('s1'), 'action', 'sync', 'plan_id', (pg_temp.plan('s1', 'T01')).id, 'plan_version', (pg_temp.plan('s1', 'T01')).version,
    'item_version', (select version from public.maintenance_package_tasks where id = pg_temp.item('p', 'T01'))))) r),
  '0/1/0/0', 'a customized item is synchronized only when selected');
select is((select format('%s|%s|%s', interval_mi, last_done_mi, replace_baseline_kind) from pg_temp.plan('s1', 'T01')),
  '3000.0|100.0|tracking', 'replacing the customization; the starting point is kept');
select is((select count(*)::int from public.preview_package_sync(pg_temp.v('p')::uuid, array[pg_temp.v('s4')::uuid]) where kind = 'addition'),
  35, 'a snowmobile not yet set up from the package can be chosen: every task is offered as an addition');

-- ---------------------------------------------------------------------------
-- Duplicate a package; copy a configured board into a package
-- ---------------------------------------------------------------------------
insert into t select 'copy', public.duplicate_maintenance_package(pg_temp.v('p')::uuid, '  Pre-season copy ')::text;
select is((select format('%s|%s', name, notes is null) from public.maintenance_packages where id = pg_temp.v('copy')::uuid),
  'Pre-season copy|t', 'Duplicate creates a new package with the new name');
select is((select count(*)::int from public.maintenance_package_tasks a
           join public.maintenance_package_tasks b on b.package_id = pg_temp.v('p')::uuid and b.task_id = a.task_id and b.deleted_at is null
           where a.package_id = pg_temp.v('copy')::uuid and a.deleted_at is null and a.position = b.position
             and private.package_template(to_jsonb(a)) = private.package_template(to_jsonb(b))),
  35, 'with every task''s settings and order (removed tasks are not copied)');
select throws_ok($$ select public.duplicate_maintenance_package(pg_temp.v('p')::uuid, 'pre-season COPY') $$,
  '23505', 'You already have a package with that name.', 'package names stay unique');
select is((select count(*)::int from public.maintenance_package_tasks where package_id = pg_temp.v('p')::uuid and deleted_at is null),
  35, 'the original package is unchanged');

with p as (insert into public.maintenance_packages (name) values ('From S2') returning id) insert into t select 'q', id::text from p;
with x as (insert into public.maintenance_tasks (sled_id, name) values (pg_temp.v('s2')::uuid, 'Local') returning id) insert into t select 'local_s2', id::text from x;
insert into public.maintenance_plans (sled_id, task_id, interval_mi) values (pg_temp.v('s2')::uuid, pg_temp.v('local_s2')::uuid, 10);
select is((select format('%s/%s/%s/%s', added, updated, unchanged, skipped) from public.copy_board_to_package(pg_temp.v('q')::uuid, pg_temp.v('s2')::uuid,
            array[(pg_temp.plan('s2', 'T01')).id, (pg_temp.plan('s2', 'T02')).id,
                  (select id from public.maintenance_plans where task_id = pg_temp.v('local_s2')::uuid)])),
  '2/0/0/1', 'copy from a configured board: 2 tasks added, the snowmobile-specific task skipped');
select is((select format('%s|%s|%s', interval_mi, interval_days, position) from public.maintenance_package_tasks where id = pg_temp.item('q', 'T01')),
  '3000.0|365|0', 'with the board item''s settings');
select is((select format('%s|%s', inspect_each_reading, tracks) from public.maintenance_package_tasks where id = pg_temp.item('q', 'T02')),
  't|inspection', 'including Every Mileage Update (starting points are not template settings)');
update public.maintenance_plans set interval_mi = 3500 where id = (pg_temp.plan('s2', 'T01')).id;
select is((select format('%s/%s/%s/%s', added, updated, unchanged, skipped) from public.copy_board_to_package(pg_temp.v('q')::uuid, pg_temp.v('s2')::uuid,
            array[(pg_temp.plan('s2', 'T01')).id, (pg_temp.plan('s2', 'T02')).id])),
  '0/1/1/0', 'copying again updates the changed task and leaves the other unchanged');

-- ---------------------------------------------------------------------------
-- Complete Package is unchanged
-- ---------------------------------------------------------------------------
insert into t select 'p_settings', md5(string_agg(to_jsonb(x)::text, ',' order by x.id)) from public.maintenance_package_tasks x
  where package_id = pg_temp.v('p')::uuid;
select lives_ok($$
  select public.save_maintenance_entry(p_idempotency_key => gen_random_uuid(), p_sled_id => pg_temp.v('s2')::uuid,
    p_performed_on => current_date, p_title => 'Pre-season', p_reading => '{"odometer_mi": 450}'::jsonb,
    p_tasks => (select jsonb_agg(jsonb_build_object('task_id', pt.task_id, 'task_name', tk.name) order by pt.position)
                from public.maintenance_package_tasks pt join public.maintenance_tasks tk on tk.id = pt.task_id
                where pt.package_id = pg_temp.v('p')::uuid and pt.deleted_at is null and pt.position <= 3))
$$, 'Complete Package saves one service record for the package''s tasks, as before');
select is((select count(*)::int from public.maintenance_entry_tasks et join public.maintenance_entries e on e.id = et.entry_id
           where e.sled_id = pg_temp.v('s2')::uuid and e.title = 'Pre-season'), 3, 'with each selected task');
select is((select last_done_source || '|' || last_done_mi from pg_temp.board('s2', 'T01')), 'service|450.0',
  'and the board counts it as done');
select is((select md5(string_agg(to_jsonb(x)::text, ',' order by x.id)) from public.maintenance_package_tasks x
           where package_id = pg_temp.v('p')::uuid), pg_temp.v('p_settings'), 'completing a package never changes the package');

-- ---------------------------------------------------------------------------
-- Removed packages, cleanup and existing data
-- ---------------------------------------------------------------------------
update public.maintenance_packages set deleted_at = now() where id = pg_temp.v('copy')::uuid;
update public.maintenance_packages set deleted_at = now() where id = pg_temp.v('p')::uuid;
select is(pg_temp.active_plans('s2'), 37, 'deleting the package removes nothing from the boards (36 from it, 1 snowmobile-specific)');
select is((select string_agg(distinct link_status, ',') from public.package_link_status(pg_temp.v('s2')::uuid)), 'package_removed',
  'its items show "Package removed"');
select throws_ok($$ select * from public.preview_package_sync(pg_temp.v('p')::uuid) $$, '42501', 'Package not found.',
  'a package in Recently Deleted cannot be applied or synchronized');
reset role;
select is((select cardinality(private.cleanup_registry_problems())), 0, 'the cleanup registry has no problems (no new tables)');
-- Purging the package (as the cleanup would, after 30 days) never touches a board item.
insert into t select 's2_plans', md5(string_agg(to_jsonb(x)::text, ',' order by x.id)) from public.maintenance_plans x where sled_id = pg_temp.v('s2')::uuid;
delete from public.maintenance_packages where id = pg_temp.v('p')::uuid;
select is((select md5(string_agg(to_jsonb(x)::text, ',' order by x.id)) from public.maintenance_plans x where sled_id = pg_temp.v('s2')::uuid),
  pg_temp.v('s2_plans'), 'purging the package leaves every board item exactly as it was');
set local role authenticated;
select pg_temp.as_user('25000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.package_link_status(pg_temp.v('s2')::uuid) where link_status = 'package_removed'),
  36, 'and they still show "Package removed"');
select is((select count(*)::int from public.maintenance_plans where source_package_id is null and sled_id = pg_temp.v('s1')::uuid
           and task_id = pg_temp.v('local_t08')::uuid), 1, 'items added individually have no package link');

select * from finish();
rollback;
