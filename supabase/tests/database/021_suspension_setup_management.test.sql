-- Tests for migration 20261130090000_suspension_setup_management: the initial
-- setup as a draft, deleting one Trail, deleting the whole setup, restoring,
-- and cleanup protections for photos of surviving Trails.
-- Everything runs in one transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(108);

insert into auth.users (id, email, email_confirmed_at) values
  ('d1111111-1111-1111-1111-111111111115', 'sm-owner@example.com', now()),
  ('d2222222-2222-2222-2222-222222222225', 'sm-mech@example.com',  now()),
  ('d3333333-3333-3333-3333-333333333335', 'sm-view@example.com',  now()),
  ('d4444444-4444-4444-4444-444444444445', 'sm-edit@example.com',  now());

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update on t to authenticated, anon;
create function pg_temp.v(p_k text) returns text language sql stable as $$ select v from t where k = p_k $$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated, anon;
create function pg_temp.j(p_setting text, p_value text) returns jsonb language sql stable as $$
  select jsonb_build_object(pg_temp.v(p_setting), p_value);
$$;
grant execute on function pg_temp.j(text, text) to authenticated, anon;
create function pg_temp.save(p_base text, p_changes jsonb, p_turns jsonb default null) returns text language sql volatile as $$
  select public.save_suspension_configuration(pg_temp.v('sled')::uuid, pg_temp.v(p_base)::uuid, p_changes,
    null, null, null, null, null, gen_random_uuid(), p_turns) ->> 'revision_id';
$$;
grant execute on function pg_temp.save(text, jsonb, jsonb) to authenticated, anon;
create function pg_temp.draft() returns public.suspension_revisions language sql stable as $$
  select r.* from public.suspension_revisions r where r.sled_id = pg_temp.v('sled')::uuid and r.is_draft and r.deleted_at is null;
$$;
grant execute on function pg_temp.draft() to authenticated, anon;
create function pg_temp.trails() returns int language sql stable as $$
  select count(*)::int from public.suspension_revisions where sled_id = pg_temp.v('sled')::uuid and not is_draft and deleted_at is null;
$$;
grant execute on function pg_temp.trails() to authenticated, anon;
create function pg_temp.active() returns uuid language sql stable as $$
  select active_revision_id from public.sled_suspension_state where sled_id = pg_temp.v('sled')::uuid;
$$;
grant execute on function pg_temp.active() to authenticated, anon;
create function pg_temp.num(p_rev text) returns int language sql stable as $$
  select config_number from public.suspension_revisions where id = pg_temp.v(p_rev)::uuid;
$$;
grant execute on function pg_temp.num(text) to authenticated, anon;
create function pg_temp.path(p_rev text) returns text language sql volatile as $$
  select pg_temp.v('sled') || '/' || pg_temp.v(p_rev) || '/' || gen_random_uuid() || '.jpg';
$$;
grant execute on function pg_temp.path(text) to authenticated, anon;
create function pg_temp.add_photo(p_rev text, p_setting text) returns text language sql volatile as $$
  select public.add_suspension_measurement_photo(pg_temp.v(p_rev)::uuid, pg_temp.v(p_setting)::uuid, pg_temp.path(p_rev)) ->> 'id';
$$;
grant execute on function pg_temp.add_photo(text, text) to authenticated, anon;
-- Everything that belongs to one Trail (values, turns, measurements, photo rows), as a fingerprint.
create function pg_temp.trail_fp(p_rev text) returns text language sql stable security definer as $$
  select md5(concat_ws('|',
    (select r.setting_values::text || r.config_number || coalesce(r.deleted_at::text, '') from public.suspension_revisions r where r.id = pg_temp.v(p_rev)::uuid),
    (select string_agg(s.setting_id || ':' || coalesce(s.cumulative_turns::text, '') || ':' || coalesce(s.measurement, '') || ':' || s.measurement_needed,
                       ',' order by s.setting_id) from public.sled_trail_settings s where s.revision_id = pg_temp.v(p_rev)::uuid),
    (select string_agg(a.setting_id || ':' || a.amount, ',' order by a.setting_id) from public.sled_turn_adjustments a where a.revision_id = pg_temp.v(p_rev)::uuid),
    (select string_agg(m.id || ':' || m.value, ',' order by m.id) from public.sled_measurement_records m where m.revision_id = pg_temp.v(p_rev)::uuid),
    (select string_agg(p.id || ':' || p.path || ':' || coalesce(p.deleted_at::text, '') || ':' || p.outdated, ',' order by p.id)
       from public.sled_measurement_photos p where p.revision_id = pg_temp.v(p_rev)::uuid)));
$$;
grant execute on function pg_temp.trail_fp(text) to authenticated, anon;

set local role authenticated;
select pg_temp.as_user('d1111111-1111-1111-1111-111111111115');
insert into t select 'sled', public.create_sled('Polaris', 'Khaos', 2025, 500, 40)::text;
insert into t select 'tok_me', token from public.create_sled_invitation(pg_temp.v('sled')::uuid, 'sm-mech@example.com', 'mechanic');
insert into t select 'tok_vi', token from public.create_sled_invitation(pg_temp.v('sled')::uuid, 'sm-view@example.com', 'viewer');
insert into t select 'tok_ed', token from public.create_sled_invitation(pg_temp.v('sled')::uuid, 'sm-edit@example.com', 'editor');
select pg_temp.as_user('d2222222-2222-2222-2222-222222222225');
select public.accept_sled_invitation(pg_temp.v('tok_me'));
select pg_temp.as_user('d3333333-3333-3333-3333-333333333335');
select public.accept_sled_invitation(pg_temp.v('tok_vi'));
select pg_temp.as_user('d4444444-4444-4444-4444-444444444445');
select public.accept_sled_invitation(pg_temp.v('tok_ed'));
select pg_temp.as_user('d1111111-1111-1111-1111-111111111115');
with x as (insert into public.suspension_settings (sled_id, name, zone, unit) values (pg_temp.v('sled')::uuid, 'Spring', 'rear_rear_shock', 'in') returning id)
insert into t select 'rear', id::text from x;
with x as (insert into public.suspension_settings (sled_id, name, zone, unit) values (pg_temp.v('sled')::uuid, 'Compression', 'front_left_shock', 'clicks') returning id)
insert into t select 'front', id::text from x;
with x as (insert into public.suspension_settings (sled_id, name, zone, unit, input_methods) values (pg_temp.v('sled')::uuid, 'Preload', 'front_left_shock', 'in', 'both') returning id)
insert into t select 'pre', id::text from x;
with x as (insert into public.suspension_settings (sled_id, name, zone, input_methods) values (pg_temp.v('sled')::uuid, 'Collar', 'rear_rear_shock', 'turns') returning id)
insert into t select 'col', id::text from x;
with x as (insert into public.suspension_settings (sled_id, name, zone, unit) values (pg_temp.v('sled')::uuid, 'Rebound', 'rear_front_shock', 'clicks') returning id)
insert into t select 'reb', id::text from x;

-- ---------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------
reset role;
select has_column('public', 'suspension_revisions', 'is_draft', 'revisions can be drafts');
select is((select column_default from information_schema.columns where table_name = 'suspension_revisions' and column_name = 'is_draft'),
  'false', 'every existing revision is a finalized Trail');
select is((select count(*)::int from pg_constraint where conname = 'suspension_revisions_restored_from_revision_id_fkey'), 0,
  'restored_from_revision_id has no foreign key (a purge never fails on it)');
select is(has_function_privilege('anon', 'public.save_suspension_draft(uuid,jsonb,text,text,text,numeric,numeric,integer)', 'execute')
          or has_function_privilege('anon', 'public.finalize_suspension_draft(uuid,integer,boolean)', 'execute')
          or has_function_privilege('anon', 'public.delete_suspension_trail(uuid,integer,uuid,boolean)', 'execute')
          or has_function_privilege('anon', 'public.delete_suspension_setup(uuid,boolean)', 'execute'), false,
  'anonymous users cannot call the new functions');
-- (Any database: CI also runs this after other tests have left Trails behind.)
select is((select count(*)::int from (select setup_id, max(config_number) as m from public.suspension_revisions
                                      where config_number is not null group by setup_id) x
           where not exists (select 1 from private.suspension_setup_numbers n where n.setup_id = x.setup_id and n.last_number >= x.m)),
  0, 'the number counter covers every existing Trail number');
select is((select cardinality(private.cleanup_registry_problems())), 0, 'the cleanup registry is complete');

-- ---------------------------------------------------------------------------
-- The initial setup as a draft
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('d3333333-3333-3333-3333-333333333335');
select throws_ok($$ select public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('rear', '11')) $$, '42501', null,
  'a viewer cannot start the initial setup');
select pg_temp.as_user('d1111111-1111-1111-1111-111111111115');
-- Session 1: the rear shock only (incomplete), with skis and carbides.
insert into t select 'draft', public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('rear', '11.5'), 'ca_pro_xpt', '7.5',
  'Started the rear', 512, 41) ->> 'revision_id';
select is((pg_temp.draft()).id::text, pg_temp.v('draft'), 'Save Progress creates the draft');
select is(pg_temp.trails(), 0, 'no Trail is created');
select is((pg_temp.draft()).config_number, null, 'the draft has no number');
select is(pg_temp.active(), null, 'nothing is active');
select is((pg_temp.draft()).setting_values -> pg_temp.v('rear') ->> 'value', '11.5', 'the rear value is kept');
select is((select ski_model || '|' || carbide_length from public.sled_suspension_state where sled_id = pg_temp.v('sled')::uuid),
  'ca_pro_xpt|7.5', 'the installed skis and carbides follow (no Trail)');
-- Session 2 (another device): the front, merged into the same draft.
select is((public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('front', '8'), null, null, null, null, null,
  (pg_temp.draft()).version) ->> 'revision_id'), pg_temp.v('draft'), 'a later session updates the same draft');
select is((select count(*)::int from public.suspension_revisions where sled_id = pg_temp.v('sled')::uuid), 1,
  'still a single row: nothing else was created');
select is((pg_temp.draft()).setting_values -> pg_temp.v('rear') ->> 'value', '11.5', 'the rear value is still there');
select is((pg_temp.draft()).setting_values -> pg_temp.v('front') ->> 'value', '8', 'and the front value is added');
select is((pg_temp.draft()).note || '|' || (pg_temp.draft()).odometer_mi || '|' || (pg_temp.draft()).ski_model,
  'Started the rear|512.0|ca_pro_xpt', 'the note, mileage and skis are kept when not given');
select throws_ok($$ select public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('reb', '10'), null, null, null, null, null, 1) $$,
  'PT409', null, 'a stale version is refused (two devices never overwrite each other)');
select throws_ok($$ select public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('col', '3'), null, null, null, null, null,
  (pg_temp.draft()).version) $$, '22023', 'Collar is adjusted in turns.', 'Turns only settings take no value');
select throws_ok($$ select public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('rear', 'soft'), null, null, null, null, null,
  (pg_temp.draft()).version) $$, '22023', 'Enter a number for Spring.', 'values are checked as for any Trail');
select lives_ok($$ select public.save_suspension_draft(pg_temp.v('sled')::uuid, jsonb_build_object(pg_temp.v('front'), ''), null, null, '', null, null,
  (pg_temp.draft()).version) $$, 'a value and the note can be cleared');
select is(coalesce((pg_temp.draft()).setting_values -> pg_temp.v('front') ->> 'value', '-') || '|' || coalesce((pg_temp.draft()).note, '-'),
  '-|-', 'cleared');
select lives_ok($$ select public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('front', '9'), null, null, null, null, null,
  (pg_temp.draft()).version) $$, 'the front value again');
-- Measurement photos attach to the draft, as to any Trail.
insert into t select 'draft_photo', pg_temp.add_photo('draft', 'rear');
select is((select count(*)::int from public.sled_measurement_photos where revision_id = pg_temp.v('draft')::uuid and deleted_at is null), 1,
  'a measurement photo is added to the draft');
-- What a draft can't do.
select throws_ok($$ insert into public.suspension_feedback (revision_id, sled_id, rating) values (pg_temp.v('draft')::uuid, pg_temp.v('sled')::uuid, 'liked') $$,
  '23514', null, 'no ride evaluation on a draft');
select throws_ok($$ select public.activate_suspension_configuration(pg_temp.v('draft')::uuid) $$, 'P0002', null, 'a draft cannot be made active');
select throws_ok($$ select public.save_suspension_configuration(pg_temp.v('sled')::uuid, null, pg_temp.j('reb', '12'),
  null, null, null, null, null, gen_random_uuid()) $$, '23514', 'Finish or discard the initial setup first.',
  'no Trail can be saved while the draft exists');
select throws_ok($$ insert into public.suspension_revisions (setup_id, sled_id, revision_number, is_draft)
  values ((pg_temp.draft()).setup_id, pg_temp.v('sled')::uuid, 1, true) $$, '23505', null, 'only one draft per snowmobile');
-- Someone else's draft: owners and editors may continue it; a mechanic only their own.
select pg_temp.as_user('d4444444-4444-4444-4444-444444444445');
select lives_ok($$ select public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('reb', '12'), null, null, 'Rebound set', null, null,
  (pg_temp.draft()).version) $$, 'an editor continues the owner''s draft');
select pg_temp.as_user('d2222222-2222-2222-2222-222222222225');
select throws_ok($$ select public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('reb', '13'), null, null, null, null, null,
  (pg_temp.draft()).version) $$, '42501', null, 'a mechanic cannot change a draft someone else started');

-- Finalize: explicit confirmation; becomes Trail 1 and the active Trail, incomplete or not.
select pg_temp.as_user('d1111111-1111-1111-1111-111111111115');
select throws_ok($$ select public.finalize_suspension_draft(pg_temp.v('draft')::uuid, (pg_temp.draft()).version) $$, '22023', null,
  'finalizing needs explicit confirmation');
select is((pg_temp.draft()).id::text, pg_temp.v('draft'), 'without it, it stays a draft');
select throws_ok($$ select public.finalize_suspension_draft(pg_temp.v('draft')::uuid, 1, true) $$, 'PT409', null, 'a stale version is refused');
select is((public.finalize_suspension_draft(pg_temp.v('draft')::uuid, (pg_temp.draft()).version, true) ->> 'config_number')::int, 1,
  'confirmed: the initial setup becomes Trail 1');
insert into t values ('t1', pg_temp.v('draft'));
select is(pg_temp.active()::text, pg_temp.v('t1'), 'and the active Trail');
select is((select count(*)::int from public.suspension_revisions where sled_id = pg_temp.v('sled')::uuid), 1,
  'no extra Trail was made by any save');
select is((select (setting_values -> pg_temp.v('rear') ->> 'value') || '|' || (setting_values -> pg_temp.v('front') ->> 'value') || '|'
                  || (setting_values ? pg_temp.v('pre'))::text || '|' || note || '|' || ski_model || '|' || carbide_length
           from public.suspension_revisions where id = pg_temp.v('t1')::uuid),
  '11.5|9|false|Rebound set|ca_pro_xpt|7.5', 'Trail 1 has everything entered, incomplete settings and all');
select is((select count(*)::int from public.sled_measurement_photos where revision_id = pg_temp.v('t1')::uuid and deleted_at is null), 1,
  'its photo is still there');
select throws_ok($$ update public.suspension_revisions set note = 'Edited' where id = pg_temp.v('t1')::uuid $$, '42501',
  'Suspension revisions cannot be changed. Save a new revision instead.', 'Trail 1 can no longer be changed');
select throws_ok($$ select public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('rear', '12')) $$, '23514',
  'This snowmobile already has Trails. Save adjustments instead.', 'no draft once there are Trails');

-- Physical adjustments create Trails as before.
insert into t select 't2', pg_temp.save('t1', null, jsonb_build_object(pg_temp.v('pre'), 2));
select is(pg_temp.num('t2'), 2, 'an adjustment creates Trail 2');
insert into t select 't2_photo', pg_temp.add_photo('t2', 'front');
insert into public.suspension_feedback (revision_id, sled_id, rating) values (pg_temp.v('t2')::uuid, pg_temp.v('sled')::uuid, 'liked');
select public.record_suspension_measurement(pg_temp.v('t2')::uuid, pg_temp.v('pre')::uuid, '4.25');
insert into t select 't3', pg_temp.save('t2', pg_temp.j('reb', '14'), jsonb_build_object(pg_temp.v('pre'), 1));
insert into t select 't4', pg_temp.save('t3', pg_temp.j('rear', '12'));
select is(pg_temp.num('t3') || ',' || pg_temp.num('t4'), '3,4', 'Trails 3 and 4');
select is((select count(*)::int from public.sled_measurement_photos where revision_id = pg_temp.v('t3')::uuid and deleted_at is null), 2,
  'Trail 3 inherited both photos');
insert into t select 'fp3', pg_temp.trail_fp('t3');
insert into t select 'fp4', pg_temp.trail_fp('t4');
insert into t select 'fp1', pg_temp.trail_fp('t1');

-- ---------------------------------------------------------------------------
-- Deleting one Trail
-- ---------------------------------------------------------------------------
select pg_temp.as_user('d2222222-2222-2222-2222-222222222225');
select throws_ok($$ select public.delete_suspension_trail(pg_temp.v('t2')::uuid, 1) $$, '42501', null, 'a mechanic cannot delete Trails');
select pg_temp.as_user('d4444444-4444-4444-4444-444444444445');
select lives_ok($$ select public.delete_suspension_trail(pg_temp.v('t2')::uuid,
  (select version from public.suspension_revisions where id = pg_temp.v('t2')::uuid)) $$, 'an editor deletes Trail 2');
select is((select (deleted_at is not null)::text from public.suspension_revisions where id = pg_temp.v('t2')::uuid), 'true',
  'Trail 2 is in Recently Deleted');
select is((select count(*)::int from public.suspension_feedback where revision_id = pg_temp.v('t2')::uuid and deleted_at is null), 0,
  'its ride evaluation went with it');
select is((select count(*)::int from public.sled_measurement_photos where revision_id = pg_temp.v('t2')::uuid and deleted_at is null), 0,
  'and its photo rows');
select is(pg_temp.trail_fp('t3'), pg_temp.v('fp3'), 'Trail 3 is untouched: values, turns, measurements and inherited photos');
select is(pg_temp.trail_fp('t4'), pg_temp.v('fp4'), 'Trail 4 is untouched');
select is(pg_temp.trail_fp('t1'), pg_temp.v('fp1'), 'Trail 1 is untouched');
select is(pg_temp.active()::text, pg_temp.v('t4'), 'the active Trail did not change');
select is((select count(*)::int from public.sled_trail_settings where revision_id = pg_temp.v('t3')::uuid), 1,
  'Trail 3 still has its turns status');

-- The active Trail: another one is made active first.
select throws_ok($$ select public.delete_suspension_trail(pg_temp.v('t4')::uuid,
  (select version from public.suspension_revisions where id = pg_temp.v('t4')::uuid)) $$, '22023', 'Choose which Trail becomes active.',
  'deleting the active Trail asks which Trail becomes active');
select throws_ok($$ update public.suspension_revisions set deleted_at = now() where id = pg_temp.v('t4')::uuid $$, '23514',
  'Make another Trail active before deleting this one.', 'the active Trail can''t be deleted directly');
select throws_ok($$ select public.delete_suspension_trail(pg_temp.v('t4')::uuid,
  (select version from public.suspension_revisions where id = pg_temp.v('t4')::uuid), pg_temp.v('t2')::uuid) $$, '22023', null,
  'a deleted Trail can''t become active');
reset role;
update public.sled_suspension_state set carbide_length = '9' where sled_id = pg_temp.v('sled')::uuid;
set local role authenticated;
select throws_ok($$ select public.delete_suspension_trail(pg_temp.v('t4')::uuid,
  (select version from public.suspension_revisions where id = pg_temp.v('t4')::uuid), pg_temp.v('t3')::uuid) $$, 'P0001', null,
  'the usual skis and carbides check applies');
select lives_ok($$ select public.delete_suspension_trail(pg_temp.v('t4')::uuid,
  (select version from public.suspension_revisions where id = pg_temp.v('t4')::uuid), pg_temp.v('t3')::uuid, true) $$,
  'confirmed: Trail 4 is deleted and Trail 3 made active');
select is(pg_temp.active()::text, pg_temp.v('t3'), 'Trail 3 is active');
select is(pg_temp.trail_fp('t3'), pg_temp.v('fp3'), 'and still untouched');

-- Numbers are never reused.
insert into t select 't5', pg_temp.save('t3', pg_temp.j('reb', '15'));
select is(pg_temp.num('t5'), 5, 'the next Trail is Trail 5 (4 is not reused)');

-- Restoring a Trail: same number, its records back, the active Trail unchanged.
select lives_ok($$ update public.suspension_revisions set deleted_at = null,
  version = (select version from public.suspension_revisions where id = pg_temp.v('t2')::uuid) where id = pg_temp.v('t2')::uuid $$,
  'Trail 2 is restored');
select is(pg_temp.num('t2'), 2, 'with its number');
select is((select count(*)::int from public.suspension_feedback where revision_id = pg_temp.v('t2')::uuid and deleted_at is null), 1,
  'its ride evaluation is back');
select is((select count(*)::int from public.sled_measurement_photos where revision_id = pg_temp.v('t2')::uuid and deleted_at is null), 2,
  'and its photos (its own and the one inherited from Trail 1)');
select is(pg_temp.active()::text, pg_temp.v('t5'), 'the active Trail is unchanged');

-- The last Trail can't be deleted on its own.
select lives_ok($$ select public.delete_suspension_trail(pg_temp.v('t1')::uuid, (select version from public.suspension_revisions where id = pg_temp.v('t1')::uuid)) $$,
  'Trail 1 deleted');
select lives_ok($$ select public.delete_suspension_trail(pg_temp.v('t2')::uuid, (select version from public.suspension_revisions where id = pg_temp.v('t2')::uuid)) $$,
  'Trail 2 deleted');
select lives_ok($$ select public.delete_suspension_trail(pg_temp.v('t3')::uuid, (select version from public.suspension_revisions where id = pg_temp.v('t3')::uuid)) $$,
  'Trail 3 deleted');
select is(pg_temp.trails(), 1, 'Trail 5 is the only one left');
select throws_ok($$ select public.delete_suspension_trail(pg_temp.v('t5')::uuid,
  (select version from public.suspension_revisions where id = pg_temp.v('t5')::uuid), pg_temp.v('t5')::uuid) $$, '22023', null,
  'the last Trail can''t be replaced by itself');
reset role;
update public.sled_suspension_state set active_revision_id = null where sled_id = pg_temp.v('sled')::uuid;
set local role authenticated;
select throws_ok($$ update public.suspension_revisions set deleted_at = now() where id = pg_temp.v('t5')::uuid $$, '23514',
  'This is the only Trail. Delete the suspension setup instead.', 'the last Trail can''t be deleted on its own');
reset role;
update public.sled_suspension_state set active_revision_id = pg_temp.v('t5')::uuid where sled_id = pg_temp.v('sled')::uuid;
set local role authenticated;

-- ---------------------------------------------------------------------------
-- Cleanup protections: a Trail is permanently deleted later; photos used by
-- surviving Trails stay (references and access), and later saves still work.
-- ---------------------------------------------------------------------------
reset role;
insert into t select 't3_photo_path', path from public.sled_measurement_photos
  where revision_id = pg_temp.v('t3')::uuid and carried_from_id is not null and setting_id = pg_temp.v('front')::uuid;
-- Trail 2 (where the front photo was uploaded) and Trail 3 expire and are purged.
-- (Backdated as the system: signed-in users can't change a deletion time.)
select set_config('request.jwt.claims', '', true);
update public.suspension_revisions set deleted_at = now() - interval '40 days' where id in (pg_temp.v('t2')::uuid, pg_temp.v('t3')::uuid);
-- Trails deleted on their own earlier than the setup (one transaction has one clock).
update public.suspension_revisions set deleted_at = now() - interval '1 day' where id in (pg_temp.v('t1')::uuid, pg_temp.v('t4')::uuid);
select is(private.cleanup_delete_root('suspension_revisions', pg_temp.v('t2')::uuid, now() - interval '30 days')
          + private.cleanup_delete_root('suspension_revisions', pg_temp.v('t3')::uuid, now() - interval '30 days'), 2,
  'the purge permanently deletes Trails 2 and 3');
select is((select count(*)::int from public.suspension_revisions where id in (pg_temp.v('t2')::uuid, pg_temp.v('t3')::uuid)), 0, 'they are gone');
select is((select count(*)::int from public.sled_measurement_photos
           where revision_id = pg_temp.v('t5')::uuid and path = pg_temp.v('t3_photo_path') and deleted_at is null), 1,
  'Trail 5 still has the photo inherited from Trail 2');
select ok(private.storage_path_referenced('suspension-photos', pg_temp.v('t3_photo_path')), 'so its file is still referenced (never swept)');
select is(private.suspension_photo_sled_id(pg_temp.v('t3_photo_path'))::text, pg_temp.v('sled'), 'and still viewable by the snowmobile''s people');
set local role authenticated;
select pg_temp.as_user('d1111111-1111-1111-1111-111111111115');
insert into t select 't6', pg_temp.save('t5', pg_temp.j('reb', '16'));
select is((select count(*)::int from public.sled_measurement_photos where revision_id = pg_temp.v('t6')::uuid and path = pg_temp.v('t3_photo_path')), 1,
  'a later Trail still carries it forward');

-- ---------------------------------------------------------------------------
-- Deleting the whole setup
-- ---------------------------------------------------------------------------
insert into t select 'old_setup', setup_id::text from public.suspension_revisions where id = pg_temp.v('t6')::uuid;
select pg_temp.as_user('d2222222-2222-2222-2222-222222222225');
select throws_ok($$ select public.delete_suspension_setup(pg_temp.v('sled')::uuid, true) $$, '42501', null, 'a mechanic cannot delete the setup');
select pg_temp.as_user('d1111111-1111-1111-1111-111111111115');
select throws_ok($$ select public.delete_suspension_setup(pg_temp.v('sled')::uuid) $$, '22023', null, 'it needs explicit confirmation');
select is((public.delete_suspension_setup(pg_temp.v('sled')::uuid, true) ->> 'trails')::int, 2, 'the owner deletes the setup (Trails 5 and 6)');
select is(pg_temp.trails(), 0, 'no Trails remain');
select is(pg_temp.active(), null, 'nothing is active');
select is((select count(*)::int || '|' || string_agg(input_methods, ',' order by name) from public.suspension_settings
           where sled_id = pg_temp.v('sled')::uuid and deleted_at is null), '5|turns,measurement,both,measurement,measurement',
  'the settings list, with units and input methods, stays');
select is((select ski_model || '|' || carbide_length from public.sled_suspension_state where sled_id = pg_temp.v('sled')::uuid),
  'ca_pro_xpt|7.5', 'and the installed skis and carbides (Trail 3''s, installed when it was made active)');
select is((select count(*)::int from public.sled_measurement_photos where sled_id = pg_temp.v('sled')::uuid and deleted_at is null), 0,
  'the photo rows went to Recently Deleted with it');

-- (Deleted "earlier" than the next setup is made: one transaction has one clock.)
reset role;
select set_config('request.jwt.claims', '', true);
update public.suspension_setups set deleted_at = deleted_at - interval '1 hour' where id = pg_temp.v('old_setup')::uuid;
update public.suspension_revisions set deleted_at = deleted_at - interval '1 hour'
  where setup_id = pg_temp.v('old_setup')::uuid and deleted_at = (select deleted_at + interval '1 hour' from public.suspension_setups where id = pg_temp.v('old_setup')::uuid);
update public.sled_measurement_photos m set deleted_at = m.deleted_at - interval '1 hour'
  from public.suspension_revisions r where m.revision_id = r.id and r.setup_id = pg_temp.v('old_setup')::uuid
  and m.deleted_at = (select deleted_at + interval '1 hour' from public.suspension_setups where id = pg_temp.v('old_setup')::uuid);
set local role authenticated;
select pg_temp.as_user('d1111111-1111-1111-1111-111111111115');

-- A new initial setup starts again at Trail 1.
insert into t select 'draft2', public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('rear', '10')) ->> 'revision_id';
select is((public.finalize_suspension_draft(pg_temp.v('draft2')::uuid, (pg_temp.draft()).version, true) ->> 'config_number')::int, 1,
  'the next initial setup becomes Trail 1 again');

-- Restoring the old setup: refused while its numbers clash; possible once the new one is deleted.
select throws_ok($$ update public.suspension_setups set deleted_at = null,
  version = (select version from public.suspension_setups where id = pg_temp.v('old_setup')::uuid) where id = pg_temp.v('old_setup')::uuid $$,
  '23514', 'This snowmobile has a newer suspension setup. Delete it before restoring this one.', 'the old setup can''t come back beside the new one');
select lives_ok($$ select public.delete_suspension_setup(pg_temp.v('sled')::uuid, true) $$, 'the new setup is deleted');
select lives_ok($$ update public.suspension_setups set deleted_at = null,
  version = (select version from public.suspension_setups where id = pg_temp.v('old_setup')::uuid) where id = pg_temp.v('old_setup')::uuid $$,
  'then the old setup is restored');
select is(pg_temp.trails(), 2, 'with its Trails (those deleted on their own stay deleted)');
select is(pg_temp.active()::text, pg_temp.v('t6'), 'and its newest Trail becomes active');
select is((select count(*)::int from public.sled_measurement_photos where revision_id = pg_temp.v('t6')::uuid and deleted_at is null), 2,
  'with its photos back');

-- ---------------------------------------------------------------------------
-- Discarding and restoring drafts
-- ---------------------------------------------------------------------------
select lives_ok($$ select public.delete_suspension_setup(pg_temp.v('sled')::uuid, true) $$, 'the setup is deleted again');
insert into t select 'draft3', public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('rear', '9')) ->> 'revision_id';
select lives_ok($$ select public.delete_suspension_trail(pg_temp.v('draft3')::uuid, (pg_temp.draft()).version) $$, 'a draft is discarded');
select is((select (deleted_at is not null)::text from public.suspension_revisions where id = pg_temp.v('draft3')::uuid), 'true',
  'it is in Recently Deleted');
insert into t select 'draft4', public.save_suspension_draft(pg_temp.v('sled')::uuid, pg_temp.j('rear', '8')) ->> 'revision_id';
select throws_ok($$ update public.suspension_revisions set deleted_at = null,
  version = (select version from public.suspension_revisions where id = pg_temp.v('draft3')::uuid) where id = pg_temp.v('draft3')::uuid $$,
  '23514', null, 'a discarded draft can''t come back beside another draft');
select lives_ok($$ select public.finalize_suspension_draft(pg_temp.v('draft4')::uuid, (pg_temp.draft()).version, true) $$, 'the other one is finalized');
select throws_ok($$ update public.suspension_revisions set deleted_at = null,
  version = (select version from public.suspension_revisions where id = pg_temp.v('draft3')::uuid) where id = pg_temp.v('draft3')::uuid $$,
  '23514', 'This snowmobile already has its setup. The draft can''t be restored.', 'nor once there are Trails');

-- ---------------------------------------------------------------------------
-- Numbers are never given again, even after the highest-numbered Trail is
-- permanently removed (a second snowmobile).
-- ---------------------------------------------------------------------------
insert into t select 'n_sled', public.create_sled('Arctic Cat', 'Riot', 2024, 300)::text;
with x as (insert into public.suspension_settings (sled_id, name, zone, unit) values (pg_temp.v('n_sled')::uuid, 'Spring', 'rear_rear_shock', 'in') returning id)
insert into t select 'n_rear', id::text from x;
insert into t select 'n1', public.save_suspension_draft(pg_temp.v('n_sled')::uuid, pg_temp.j('n_rear', '10')) ->> 'revision_id';
select public.finalize_suspension_draft(pg_temp.v('n1')::uuid, (select version from public.suspension_revisions where id = pg_temp.v('n1')::uuid), true);
insert into t select 'n2', public.save_suspension_configuration(pg_temp.v('n_sled')::uuid, pg_temp.v('n1')::uuid, pg_temp.j('n_rear', '11'),
  null, null, null, null, null, gen_random_uuid(), null) ->> 'revision_id';
insert into t select 'n3', public.save_suspension_configuration(pg_temp.v('n_sled')::uuid, pg_temp.v('n2')::uuid, pg_temp.j('n_rear', '12'),
  null, null, null, null, null, gen_random_uuid(), null) ->> 'revision_id';
select public.delete_suspension_trail(pg_temp.v('n3')::uuid, (select version from public.suspension_revisions where id = pg_temp.v('n3')::uuid),
  pg_temp.v('n2')::uuid, true);
reset role;
select set_config('request.jwt.claims', '', true);
update public.suspension_revisions set deleted_at = now() - interval '40 days' where id = pg_temp.v('n3')::uuid;
select is(private.cleanup_delete_root('suspension_revisions', pg_temp.v('n3')::uuid, now() - interval '30 days'), 1,
  'Trail 3, the highest number, is permanently removed by the cleanup');
select is((select last_number from private.suspension_setup_numbers
           where setup_id = (select setup_id from public.suspension_revisions where id = pg_temp.v('n2')::uuid)), 3,
  'the setup still remembers Trail 3 was given');
set local role authenticated;
select pg_temp.as_user('d1111111-1111-1111-1111-111111111115');
select throws_ok($$ select * from private.suspension_setup_numbers $$, '42501', null, 'signed-in users cannot read or change the counter');
insert into t select 'n4', public.save_suspension_configuration(pg_temp.v('n_sled')::uuid, pg_temp.v('n2')::uuid, pg_temp.j('n_rear', '13'),
  null, null, null, null, null, gen_random_uuid(), null) ->> 'revision_id';
select is((select config_number from public.suspension_revisions where id = pg_temp.v('n4')::uuid), 4,
  'the next Trail is Trail 4: number 3 is not given again after the purge');
select lives_ok($$ select public.delete_suspension_setup(pg_temp.v('n_sled')::uuid, true) $$, 'the whole setup is deleted');
insert into t select 'n5', public.save_suspension_draft(pg_temp.v('n_sled')::uuid, pg_temp.j('n_rear', '9')) ->> 'revision_id';
select is((public.finalize_suspension_draft(pg_temp.v('n5')::uuid, (select version from public.suspension_revisions where id = pg_temp.v('n5')::uuid), true)
           ->> 'config_number')::int, 1, 'only deleting the whole setup starts the numbers again at Trail 1');

-- The audit log keeps the deletions and restores.
reset role;
select ok((select count(*) from public.audit_log where table_name = 'suspension_revisions' and 'deleted_at' = any (changed_fields)
           and sled_id = pg_temp.v('sled')::uuid) >= 6, 'deletions and restores are in the audit log');
select is((select deletion_enabled or retention_enabled from private.cleanup_settings), false, 'cleanup deletion and retention stay off');

select * from finish();
rollback;
