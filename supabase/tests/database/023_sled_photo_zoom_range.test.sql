-- Tests for migration 20261202090000_sled_photo_zoom_range: the photo may be
-- zoomed out to 0.25x (Custom, stored as photo_fit 'fill'); everything else
-- about the framing is as Migration 16 made it.
-- Everything runs in one transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

insert into auth.users (id, email, email_confirmed_at) values
  ('f5555555-5555-5555-5555-555555555517', 'zr-owner@example.com', now()),
  ('f6666666-6666-6666-6666-666666666617', 'zr-mech@example.com',  now());

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update on t to authenticated, anon;
create function pg_temp.v(p_k text) returns text language sql stable as $$ select v from t where k = p_k $$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated, anon;
create function pg_temp.framing() returns text language sql stable security definer as $$
  select photo_fit || '|' || photo_focus_x || '|' || photo_focus_y || '|' || photo_zoom from public.sleds where id = pg_temp.v('sled')::uuid;
$$;
grant execute on function pg_temp.framing() to authenticated, anon;
create function pg_temp.ver() returns integer language sql stable security definer as $$
  select version from public.sleds where id = pg_temp.v('sled')::uuid;
$$;
grant execute on function pg_temp.ver() to authenticated, anon;

-- Structure: only the zoom check changed.
select is((select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.sleds'::regclass and conname = 'sleds_photo_zoom_check'),
  'CHECK (((photo_zoom >= 0.25) AND (photo_zoom <= (3)::numeric)))', 'zoom may be 0.25 to 3');
select is((select column_default || ':' || is_nullable || ':' || numeric_precision || ',' || numeric_scale from information_schema.columns
           where table_schema = 'public' and table_name = 'sleds' and column_name = 'photo_zoom'), '1:NO:4,2',
  'the zoom column is unchanged (default 1.0x, today''s look)');
select is((select count(*)::int from pg_constraint where conrelid = 'public.sleds'::regclass
           and conname in ('sleds_photo_fit_check', 'sleds_photo_focus_x_check', 'sleds_photo_focus_y_check', 'sleds_photo_framing_needs_photo')), 4,
  'the other framing checks are still there');
select has_trigger('public', 'sleds', 'photo_framing', 'the reset trigger is unchanged');

-- An owner with a photo zooms out.
set local role authenticated;
select pg_temp.as_user('f5555555-5555-5555-5555-555555555517');
insert into t select 'sled', public.create_sled('Ski-Doo', 'Summit', 2024, 300)::text;
insert into t select 'tok', token from public.create_sled_invitation(pg_temp.v('sled')::uuid, 'zr-mech@example.com', 'mechanic');
select is(pg_temp.framing(), 'fill|50.00|50.00|1.00', 'a new snowmobile still has the default framing');
select throws_ok($$ update public.sleds set photo_zoom = 0.5, version = pg_temp.ver() where id = pg_temp.v('sled')::uuid $$,
  '23514', null, 'no zooming out without a photo (no photo, no framing)');
update public.sleds set photo_path = pg_temp.v('sled') || '/' || gen_random_uuid() || '.jpg', version = pg_temp.ver() where id = pg_temp.v('sled')::uuid;
select lives_ok($$ update public.sleds set photo_zoom = 0.25, photo_focus_x = 0, photo_focus_y = 100, version = pg_temp.ver()
  where id = pg_temp.v('sled')::uuid $$, 'zoom out to 0.25x, positioned in a corner');
select is(pg_temp.framing(), 'fill|0.00|100.00|0.25', 'saved');
select lives_ok($$ update public.sleds set photo_zoom = 0.62, version = pg_temp.ver() where id = pg_temp.v('sled')::uuid $$,
  'any zoom in between (two decimals)');
select throws_ok($$ update public.sleds set photo_zoom = 0.24, version = pg_temp.ver() where id = pg_temp.v('sled')::uuid $$,
  '23514', null, 'below 0.25x is refused');
select throws_ok($$ update public.sleds set photo_zoom = 3.01, version = pg_temp.ver() where id = pg_temp.v('sled')::uuid $$,
  '23514', null, 'above 3x is still refused');
select throws_ok($$ update public.sleds set photo_focus_x = 100.01, version = pg_temp.ver() where id = pg_temp.v('sled')::uuid $$,
  '23514', null, 'the focal point is still 0-100 % (the photo never leaves the card)');
select is(pg_temp.framing(), 'fill|0.00|100.00|0.62', 'refused saves changed nothing');

-- A mechanic still can't change it.
select pg_temp.as_user('f6666666-6666-6666-6666-666666666617');
select public.accept_sled_invitation(pg_temp.v('tok'));
update public.sleds set photo_zoom = 0.3, version = pg_temp.ver() where id = pg_temp.v('sled')::uuid;
select is(pg_temp.framing(), 'fill|0.00|100.00|0.62', 'a mechanic changes nothing');

-- A new photo still starts at the default framing (Reset's centred 1.0x).
select pg_temp.as_user('f5555555-5555-5555-5555-555555555517');
update public.sleds set photo_path = pg_temp.v('sled') || '/' || gen_random_uuid() || '.webp', version = pg_temp.ver() where id = pg_temp.v('sled')::uuid;
select is(pg_temp.framing(), 'fill|50.00|50.00|1.00', 'replacing the photo resets a zoomed-out framing');

reset role;
select is((select deletion_enabled or retention_enabled from private.cleanup_settings), false, 'cleanup deletion and retention stay off');
select is((select cardinality(private.cleanup_registry_problems())), 0, 'the cleanup registry is complete');

select * from finish();
rollback;
