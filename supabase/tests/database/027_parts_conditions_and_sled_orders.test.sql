-- Tests for migration 20261209090000_parts_conditions_and_sled_orders
-- (Parts Inventory Stage 1 refinements): condition records grouped under one
-- part (one per condition, owner-only, one level deep, stock and history per
-- record), shopping list items for the owner's own snowmobile, and the
-- installed date of received items. Everything else from Migration 20 keeps
-- working. Runs in one transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(31);

-- O owner (sled S, shares it with editor E), X another owner.
insert into auth.users (id, email, email_confirmed_at) values
  ('27000000-0000-0000-0000-000000000001', 'cond-owner@example.com', now()),
  ('27000000-0000-0000-0000-000000000002', 'cond-editor@example.com', now()),
  ('27000000-0000-0000-0000-000000000004', 'cond-other@example.com', now());

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update on t to authenticated, anon;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select v::uuid from t where k = p_k $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.v(p_k text) returns text language sql stable as $$ select v from t where k = p_k $$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated, anon;
create function pg_temp.on_hand(p_part text) returns numeric language sql stable security definer as $$
  select coalesce(sum(quantity), 0) from public.part_stock where part_id = pg_temp.u(p_part);
$$;
grant execute on function pg_temp.on_hand(text) to authenticated, anon;
create function pg_temp.history(p_part text) returns int language sql stable security definer as $$
  select count(*)::int from public.part_transactions where part_id = pg_temp.u(p_part);
$$;
grant execute on function pg_temp.history(text) to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------
select has_column('public', 'parts', 'variant_of', 'parts.variant_of exists');
select has_column('public', 'shopping_items', 'sled_id', 'shopping_items.sled_id exists');
select has_column('public', 'shopping_items', 'installed_on', 'shopping_items.installed_on exists');
select is(private.cleanup_registry_problems(), '{}'::text[], 'the cleanup registry has no problems');
select is((select deletion_enabled from private.cleanup_settings), false, 'cleanup deletion stays off');
select ok(not has_function_privilege('authenticated', 'private.tg_parts_variant_check()', 'execute')
          and not has_function_privilege('authenticated', 'private.tg_shopping_items_sled_check()', 'execute'),
  'the new trigger functions cannot be called directly');

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('27000000-0000-0000-0000-000000000004');
insert into t select 'xsled', public.create_sled('Lynx', 'Rave', 2020, 0, 0)::text;
insert into t select 'xpart', public.save_part(gen_random_uuid(), '{"name": "X belt", "condition": "new"}') ->> 'part_id';

select pg_temp.as_user('27000000-0000-0000-0000-000000000001');
insert into t select 'sled', public.create_sled('Polaris', 'RMK', 2024, 100, 5)::text;
insert into t select 'tok', token from public.create_sled_invitation(pg_temp.u('sled'), 'cond-editor@example.com', 'editor');
with l as (insert into public.part_locations (name) values ('Bin 1') returning id) insert into t select 'bin', id::text from l;
insert into t select 'belt', public.save_part(gen_random_uuid(), '{"name": "Drive belt", "condition": "new"}',
  '[{"number": "3211180", "kind": "primary"}]', null, null, format('[{"location_id": "%s", "quantity": 2}]', pg_temp.v('bin'))::jsonb) ->> 'part_id';
select pg_temp.as_user('27000000-0000-0000-0000-000000000002');
select public.accept_sled_invitation(pg_temp.v('tok'));
insert into t select 'esled', public.create_sled('Arctic Cat', 'M8000', 2021, 0, 0)::text;
select pg_temp.as_user('27000000-0000-0000-0000-000000000001');

select is((select variant_of from public.parts where id = pg_temp.u('belt')), null::uuid, 'a new part is its own group');

-- ---------------------------------------------------------------------------
-- Condition records
-- ---------------------------------------------------------------------------
with p as (insert into public.parts (name, condition, variant_of) values ('Drive belt', 'used', pg_temp.u('belt')) returning id)
  insert into t select 'used', id::text from p;
select isnt(pg_temp.u('used'), null::uuid, 'the owner adds a Used record to the part');
select throws_ok(format($$ insert into public.parts (name, condition, variant_of) values ('Drive belt', 'used', '%s') $$, pg_temp.v('belt')),
  '23505', null, 'a second active Used record in the same group is refused');
select throws_ok(format($$ insert into public.parts (name, condition, variant_of) values ('Drive belt', 'new', '%s') $$, pg_temp.v('belt')),
  '23505', null, 'the root''s own condition counts too');
with p as (insert into public.parts (name, condition, variant_of) values ('Drive belt', null, pg_temp.u('belt')) returning id)
  insert into t select 'unset', id::text from p;
select isnt(pg_temp.u('unset'), null::uuid, 'a record with no condition set can join the group');
select throws_ok(format($$ insert into public.parts (name, condition, variant_of) values ('Drive belt', 'rebuilt', '%s') $$, pg_temp.v('used')),
  '23514', 'Choose the main record of that part.', 'groups are one level deep');
select throws_ok(format($$ update public.parts set variant_of = '%s', version = version where id = '%s' $$, pg_temp.v('used'), pg_temp.v('belt')),
  '23514', null, 'a root with records under it cannot join another group');
select throws_ok(format($$ update public.parts set variant_of = id, version = version where id = '%s' $$, pg_temp.v('unset')),
  '23514', null, 'a record cannot be its own root');
select throws_ok(format($$ insert into public.parts (name, condition, variant_of) values ('Mine', 'used', '%s') $$, pg_temp.v('xpart')),
  '23503', 'Part not found.', 'another owner''s part cannot be a group root');

-- Stock and history stay per record (Migration 20 functions unchanged).
select public.adjust_part_stock(gen_random_uuid(), pg_temp.u('used'), 'add', 1, pg_temp.u('bin'), 'other', 'Off the RMK', current_date);
select is(pg_temp.on_hand('used'), 1.00, 'Used stock is added to the Used record');
select is(pg_temp.on_hand('belt'), 2.00, 'New stock is unchanged');
select is(pg_temp.history('used'), 1, 'the Used record has its own history');
select lives_ok(format($$ select public.transfer_part_stock(gen_random_uuid(), '%s', 1, '%s', null) $$, pg_temp.v('used'), pg_temp.v('bin')),
  'Used stock transfers on its own');

-- Delete, then the same condition can be added again; restoring the old one would duplicate.
update public.parts set deleted_at = now(), version = version where id = pg_temp.u('unset');
with p as (insert into public.parts (name, condition, variant_of) values ('Drive belt', null, pg_temp.u('belt')) returning id)
  insert into t select 'unset2', id::text from p;
select isnt(pg_temp.u('unset2'), null::uuid, 'a deleted condition record frees its condition');
select throws_ok(format($$ update public.parts set deleted_at = null, version = version where id = '%s' $$, pg_temp.v('unset')),
  '23505', null, 'restoring it while another record has that condition is refused');

-- A deleted root takes no new records.
update public.parts set deleted_at = now(), version = version where id = pg_temp.u('belt');
select throws_ok(format($$ insert into public.parts (name, condition, variant_of) values ('Drive belt', 'rebuilt', '%s') $$, pg_temp.v('belt')),
  '42501', null, 'a deleted part takes no new condition records');
update public.parts set deleted_at = null, version = version where id = pg_temp.u('belt');

-- Matching by number is unchanged: records are grouped only through variant_of.
insert into t select 'other', public.save_part(gen_random_uuid(), '{"name": "Another belt"}', '[{"number": "321-1180", "kind": "primary"}]') ->> 'part_id';
select is((select variant_of from public.parts where id = pg_temp.u('other')), null::uuid,
  'a part with a matching number is not grouped automatically');
select is((select count(*)::int from public.find_part_matches(array['3211180'])), 2, 'both still match the number');

-- ---------------------------------------------------------------------------
-- Shopping list: for a snowmobile; installed
-- ---------------------------------------------------------------------------
with i as (insert into public.shopping_items (name, quantity, sled_id) values ('Carbides', 2, pg_temp.u('sled')) returning id)
  insert into t select 'item', id::text from i;
select is((select sled_id from public.shopping_items where id = pg_temp.u('item')), pg_temp.u('sled'),
  'an item can be for one of the owner''s snowmobiles, without a task or issue');
select throws_ok(format($$ insert into public.shopping_items (name, quantity, sled_id) values ('X', 1, '%s') $$, pg_temp.v('xsled')),
  '42501', 'Choose one of your own snowmobiles.', 'not for another owner''s snowmobile');
select pg_temp.as_user('27000000-0000-0000-0000-000000000002');
select throws_ok(format($$ insert into public.shopping_items (name, quantity, sled_id) values ('X', 1, '%s') $$, pg_temp.v('sled')),
  '42501', 'Choose one of your own snowmobiles.', 'an editor''s list cannot hold the owner''s snowmobile');
select pg_temp.as_user('27000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.shopping_items where sled_id is null), 0, 'existing behaviour: no snowmobile unless chosen');

select throws_ok(format($$ update public.shopping_items set installed_on = current_date, version = version where id = '%s' $$, pg_temp.v('item')),
  '23514', null, 'only received items can be marked installed');
select public.receive_shopping_item(gen_random_uuid(), pg_temp.u('item'), 1, 2, 'installed');
select lives_ok(format($$ update public.shopping_items set installed_on = current_date, version = version where id = '%s' $$, pg_temp.v('item')),
  'a received item is marked installed');
select is((select status from public.shopping_items where id = pg_temp.u('item')), 'received', 'it stays Received');

select * from finish();
rollback;
