-- Tests for migration 20261201090000_sled_photo_framing: the snowmobile
-- photo's framing (Fill / Fit, focal point, zoom), its defaults, ranges and
-- permissions, and the reset when the photo changes.
-- Everything runs in one transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(36);

insert into auth.users (id, email, email_confirmed_at) values
  ('f1111111-1111-1111-1111-111111111116', 'pf-owner@example.com', now()),
  ('f2222222-2222-2222-2222-222222222226', 'pf-edit@example.com',  now()),
  ('f3333333-3333-3333-3333-333333333336', 'pf-mech@example.com',  now()),
  ('f4444444-4444-4444-4444-444444444446', 'pf-view@example.com',  now());

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update on t to authenticated, anon;
-- Just below the lowest zoom: 1 with Migration 16 alone, 0.25 since Migration 17.
insert into t select 'below_min_zoom',
  case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261202090000') then '0.24' else '0.99' end;
create function pg_temp.v(p_k text) returns text language sql stable as $$ select v from t where k = p_k $$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated, anon;
create function pg_temp.framing(p_sled text) returns text language sql stable security definer as $$
  select photo_fit || '|' || photo_focus_x || '|' || photo_focus_y || '|' || photo_zoom from public.sleds where id = pg_temp.v(p_sled)::uuid;
$$;
grant execute on function pg_temp.framing(text) to authenticated, anon;
create function pg_temp.ver(p_sled text) returns integer language sql stable security definer as $$
  select version from public.sleds where id = pg_temp.v(p_sled)::uuid;
$$;
grant execute on function pg_temp.ver(text) to authenticated, anon;
create function pg_temp.photo(p_sled text) returns text language sql volatile as $$
  select pg_temp.v(p_sled) || '/' || gen_random_uuid() || '.jpg';
$$;
grant execute on function pg_temp.photo(text) to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------
select has_column('public', 'sleds', 'photo_fit', 'sleds.photo_fit');
select has_column('public', 'sleds', 'photo_focus_x', 'sleds.photo_focus_x');
select has_column('public', 'sleds', 'photo_focus_y', 'sleds.photo_focus_y');
select has_column('public', 'sleds', 'photo_zoom', 'sleds.photo_zoom');
select is((select string_agg(column_name || ':' || column_default || ':' || is_nullable, ',' order by column_name)
           from information_schema.columns where table_schema = 'public' and table_name = 'sleds'
             and column_name in ('photo_fit', 'photo_focus_x', 'photo_focus_y', 'photo_zoom')),
  'photo_fit:''fill''::text:NO,photo_focus_x:50:NO,photo_focus_y:50:NO,photo_zoom:1:NO',
  'defaults are today''s look: Fill, centred, 1x (required)');
select has_trigger('public', 'sleds', 'photo_framing', 'the framing resets when the photo changes');
select is(has_function_privilege('authenticated', 'private.tg_sleds_photo_framing()', 'execute'), false,
  'nobody calls the trigger function directly');

-- ---------------------------------------------------------------------------
-- An owner, an editor, a mechanic and a viewer
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('f1111111-1111-1111-1111-111111111116');
insert into t select 'sled', public.create_sled('Polaris', 'RMK', 2023, 800)::text;
insert into t select 'tok_ed', token from public.create_sled_invitation(pg_temp.v('sled')::uuid, 'pf-edit@example.com', 'editor');
insert into t select 'tok_me', token from public.create_sled_invitation(pg_temp.v('sled')::uuid, 'pf-mech@example.com', 'mechanic');
insert into t select 'tok_vi', token from public.create_sled_invitation(pg_temp.v('sled')::uuid, 'pf-view@example.com', 'viewer');
select pg_temp.as_user('f2222222-2222-2222-2222-222222222226');
select public.accept_sled_invitation(pg_temp.v('tok_ed'));
select pg_temp.as_user('f3333333-3333-3333-3333-333333333336');
select public.accept_sled_invitation(pg_temp.v('tok_me'));
select pg_temp.as_user('f4444444-4444-4444-4444-444444444446');
select public.accept_sled_invitation(pg_temp.v('tok_vi'));
select pg_temp.as_user('f1111111-1111-1111-1111-111111111116');

select is(pg_temp.framing('sled'), 'fill|50.00|50.00|1.00', 'a new snowmobile has the default framing');

-- No photo, no framing.
select throws_ok($$ update public.sleds set photo_zoom = 2, version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid $$,
  '23514', null, 'without a photo the framing stays the default');

-- A photo, framed afterwards (as Add snowmobile does: attach, then framing).
insert into t select 'p1', pg_temp.photo('sled');
update public.sleds set photo_path = pg_temp.v('p1'), version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid;
select is(pg_temp.framing('sled'), 'fill|50.00|50.00|1.00', 'attaching a photo keeps the default framing');
select lives_ok($$ update public.sleds set photo_focus_x = 30, photo_focus_y = 72.5, photo_zoom = 1.75, version = pg_temp.ver('sled')
  where id = pg_temp.v('sled')::uuid $$, 'the owner frames the photo');
select is(pg_temp.framing('sled'), 'fill|30.00|72.50|1.75', 'saved');
select lives_ok($$ update public.sleds set photo_fit = 'fit', version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid $$,
  'the owner switches to Fit');
select is(pg_temp.framing('sled'), 'fit|30.00|72.50|1.75', 'Fit keeps the focal point and zoom for switching back');

-- Ranges.
select throws_ok($$ update public.sleds set photo_fit = 'stretch', version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid $$,
  '23514', null, 'only Fill or Fit');
select throws_ok($$ update public.sleds set photo_focus_x = 100.01, version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid $$,
  '23514', null, 'focal point at most 100 %');
select throws_ok($$ update public.sleds set photo_focus_y = -1, version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid $$,
  '23514', null, 'focal point at least 0 %');
-- The lowest zoom: 1 with Migration 16 alone; 0.25 since Migration 17 (zooming out). Below it is refused.
select throws_ok(
  format('update public.sleds set photo_zoom = %s, version = %s where id = %L',
         pg_temp.v('below_min_zoom'),
         pg_temp.ver('sled'), pg_temp.v('sled')),
  '23514', null, 'zoom below the lowest allowed is refused');
select throws_ok($$ update public.sleds set photo_zoom = 3.01, version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid $$,
  '23514', null, 'zoom at most 3');
select lives_ok($$ update public.sleds set photo_focus_x = 0, photo_focus_y = 100, photo_zoom = 3, version = pg_temp.ver('sled')
  where id = pg_temp.v('sled')::uuid $$, 'the edges of the ranges are allowed');

-- Another device's stale save is refused (the existing version check).
select throws_ok($$ update public.sleds set photo_zoom = 2, version = pg_temp.ver('sled') - 1 where id = pg_temp.v('sled')::uuid $$,
  'PT409', null, 'a save from an out-of-date copy is refused');
select is(pg_temp.framing('sled'), 'fit|0.00|100.00|3.00', 'and changes nothing');

-- Editing other details keeps the framing.
update public.sleds set nickname = 'Blue', version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid;
select is(pg_temp.framing('sled'), 'fit|0.00|100.00|3.00', 'editing other details keeps the framing');
update public.sleds set photo_path = pg_temp.v('p1'), version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid;
select is(pg_temp.framing('sled'), 'fit|0.00|100.00|3.00', 'saving the same photo again keeps the framing');

-- Roles: editors frame; mechanics and viewers can't (the existing update policy).
select pg_temp.as_user('f2222222-2222-2222-2222-222222222226');
select lives_ok($$ update public.sleds set photo_fit = 'fill', photo_focus_x = 40, photo_zoom = 1.5, version = pg_temp.ver('sled')
  where id = pg_temp.v('sled')::uuid $$, 'an editor frames the photo');
select is(pg_temp.framing('sled'), 'fill|40.00|100.00|1.50', 'saved by the editor');
select pg_temp.as_user('f3333333-3333-3333-3333-333333333336');
update public.sleds set photo_zoom = 2.5, version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid;
select is(pg_temp.framing('sled'), 'fill|40.00|100.00|1.50', 'a mechanic changes nothing');
select pg_temp.as_user('f4444444-4444-4444-4444-444444444446');
update public.sleds set photo_zoom = 2.5, version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid;
select is(pg_temp.framing('sled'), 'fill|40.00|100.00|1.50', 'a viewer changes nothing');
select is((select photo_fit from public.sleds where id = pg_temp.v('sled')::uuid), 'fill', 'viewers can read the framing');

-- A new photo, or none, resets the framing.
select pg_temp.as_user('f1111111-1111-1111-1111-111111111116');
insert into t select 'p2', pg_temp.photo('sled');
update public.sleds set photo_path = pg_temp.v('p2'), version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid;
select is(pg_temp.framing('sled'), 'fill|50.00|50.00|1.00', 'replacing the photo resets the framing');
update public.sleds set photo_focus_y = 20, version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid;
select lives_ok($$ update public.sleds set photo_path = pg_temp.v('p1'), photo_focus_y = 20, version = pg_temp.ver('sled')
  where id = pg_temp.v('sled')::uuid $$, 'a framing sent with a new photo is not kept (the new photo starts at the default)');
select is(pg_temp.framing('sled'), 'fill|50.00|50.00|1.00', 'default after the photo change');
update public.sleds set photo_fit = 'fit', version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid;
update public.sleds set photo_path = null, version = pg_temp.ver('sled') where id = pg_temp.v('sled')::uuid;
select is(pg_temp.framing('sled'), 'fill|50.00|50.00|1.00', 'removing the photo resets the framing');

-- History.
reset role;
select ok((select count(*) from public.audit_log where table_name = 'sleds' and record_id = pg_temp.v('sled')::uuid
           and 'photo_zoom' = any (changed_fields)) >= 3, 'framing changes are in the audit history');
select is((select deletion_enabled or retention_enabled from private.cleanup_settings), false, 'cleanup deletion and retention stay off');
select is((select cardinality(private.cleanup_registry_problems())), 0, 'the cleanup registry is complete');

select * from finish();
rollback;
