-- Tests for migration 20261208090000_parts_inventory (Parts Inventory,
-- Observation #2): owner-only master inventory, part numbers and matching,
-- locations, stock that never goes negative and always matches its history,
-- idempotent stock requests, transfers, shopping list receiving, issue Parts
-- Needed and availability, service record deduction (atomic and retry-safe),
-- delete with return / restore with deduct again (each at most once), CSV
-- import, photos, the cleanup registry, and save_maintenance_entry unchanged
-- for calls without inventory lines.
-- Everything runs in one transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(192);

-- O owner, E editor and V viewer of O's sled S1, X another owner.
insert into auth.users (id, email, email_confirmed_at) values
  ('26000000-0000-0000-0000-000000000001', 'inv-owner@example.com', now()),
  ('26000000-0000-0000-0000-000000000002', 'inv-editor@example.com', now()),
  ('26000000-0000-0000-0000-000000000003', 'inv-viewer@example.com', now()),
  ('26000000-0000-0000-0000-000000000004', 'inv-other@example.com', now());

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update on t to authenticated, anon;
create function pg_temp.v(p_k text) returns text language sql stable as $$ select v from t where k = p_k $$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create function pg_temp.u(p_k text) returns uuid language sql stable as $$ select v::uuid from t where k = p_k $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated, anon;
-- Stock and history read as the database owner (whatever the current user).
create function pg_temp.on_hand(p_part text) returns numeric language sql stable security definer as $$
  select coalesce(sum(quantity), 0) from public.part_stock where part_id = pg_temp.u(p_part);
$$;
grant execute on function pg_temp.on_hand(text) to authenticated, anon;
create function pg_temp.at(p_part text, p_location text) returns numeric language sql stable security definer as $$
  select coalesce(sum(quantity), 0) from public.part_stock
  where part_id = pg_temp.u(p_part) and location_id is not distinct from pg_temp.u(p_location);
$$;
grant execute on function pg_temp.at(text, text) to authenticated, anon;
create function pg_temp.tx(p_part text, p_kind text) returns int language sql stable security definer as $$
  select count(*)::int from public.part_transactions where part_id = pg_temp.u(p_part) and kind = p_kind;
$$;
grant execute on function pg_temp.tx(text, text) to authenticated, anon;
-- Stock equals the sum of its history (add/receive/return in, remove/install out; transfers net zero).
create function pg_temp.balanced(p_part text) returns boolean language sql stable security definer as $$
  select pg_temp.on_hand(p_part) = coalesce(sum(case when kind in ('add', 'receive', 'return') then quantity
                                                     when kind in ('remove', 'install') then -quantity else 0 end), 0)
  from public.part_transactions where part_id = pg_temp.u(p_part);
$$;
grant execute on function pg_temp.balanced(text) to authenticated, anon;
create function pg_temp.photo(p_owner text) returns text language sql volatile as $$
  select p_owner || '/' || gen_random_uuid() || '.jpg';
$$;
grant execute on function pg_temp.photo(text) to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Structure, privileges, registry
-- ---------------------------------------------------------------------------
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
             and c.relname in ('parts', 'part_numbers', 'part_locations', 'part_stock', 'part_transactions', 'part_sled_fits',
                               'part_vehicle_fits', 'inventory_photos', 'shopping_items', 'issue_parts_needed')),
  10, 'the ten inventory tables exist with Row Level Security');
select ok(not exists (select 1 from unnest(array['parts', 'part_numbers', 'part_locations', 'part_stock', 'part_transactions',
                                                 'part_sled_fits', 'part_vehicle_fits', 'inventory_photos', 'shopping_items',
                                                 'issue_parts_needed']) x
                      where has_table_privilege('authenticated', 'public.' || x, 'delete')
                         or has_table_privilege('anon', 'public.' || x, 'select')),
  'no hard deletes (Recently Deleted instead) and no anonymous access');
select ok(not has_table_privilege('authenticated', 'public.part_stock', 'insert')
          and not has_table_privilege('authenticated', 'public.part_stock', 'update')
          and not has_table_privilege('authenticated', 'public.part_transactions', 'insert')
          and not has_table_privilege('authenticated', 'public.part_transactions', 'update'),
  'stock and history change only through the inventory functions');
select is((select count(*)::int from unnest(array[
             'public.adjust_part_stock(uuid,uuid,text,numeric,uuid,text,text,date)',
             'public.transfer_part_stock(uuid,uuid,numeric,uuid,uuid,text,date)',
             'public.save_part(uuid,jsonb,jsonb,uuid[],jsonb,jsonb)', 'public.find_part_matches(text[])',
             'public.issue_parts_availability(uuid)', 'public.receive_shopping_item(uuid,uuid,integer,numeric,text,uuid,uuid,date)',
             'public.delete_service_record(uuid,integer,boolean)', 'public.restore_service_record(uuid,boolean)',
             'public.resolve_issue_with_parts(uuid,uuid,integer,date,text,uuid,jsonb)', 'public.import_parts(uuid,jsonb)']) f
           where has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')),
  10, 'the ten inventory functions are for signed-in users only');
select is((select count(*)::int from unnest(array[
             'private.inventory_change(uuid,uuid,numeric)', 'private.inventory_lock_part(uuid)',
             'private.inventory_check_location(uuid)', 'private.inventory_check_quantity(numeric)']) f
           where has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')),
  0, 'the low-level stock helpers cannot be called directly');
select is((select public from storage.buckets where id = 'part-photos'), false, 'the part-photos bucket is private');
select is((select file_size_limit from storage.buckets where id = 'part-photos'), 5242880::bigint, 'part photos are limited to 5 MB');
select is((select allowed_mime_types from storage.buckets where id = 'part-photos'), array['image/jpeg', 'image/webp'],
  'only JPEG and WebP part photos are accepted');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects'
           and policyname like 'SledWerx part photos:%' and roles = '{authenticated}'), 3,
  'three part-photo storage policies, for signed-in users only');
select is(private.cleanup_registry_problems(), '{}'::text[], 'the cleanup registry is complete with the inventory tables');
select is((select deletion_enabled from private.cleanup_settings), false, 'cleanup deletion stays off');
select is((select pronargs::int from pg_proc where oid = 'public.save_maintenance_entry'::regproc), 13,
  'save_maintenance_entry keeps its signature');
select is((select prosecdef from pg_proc where oid = 'public.save_maintenance_entry'::regproc), false,
  'save_maintenance_entry is still security invoker');
select ok(has_function_privilege('authenticated', 'public.save_maintenance_entry(uuid,uuid,date,text,text,text,numeric,numeric,boolean,jsonb,jsonb,jsonb,text)', 'execute')
          and not has_function_privilege('anon', 'public.save_maintenance_entry(uuid,uuid,date,text,text,text,numeric,numeric,boolean,jsonb,jsonb,jsonb,text)', 'execute'),
  'save_maintenance_entry grants are unchanged');

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('26000000-0000-0000-0000-000000000001');
insert into t select 's1', public.create_sled('Polaris', 'RMK', 2024, 100, 5)::text;
insert into t select 's2', public.create_sled('Ski-Doo', 'Summit', 2023, 400, 20)::text;
insert into t select 'tok_ed', token from public.create_sled_invitation(pg_temp.u('s1'), 'inv-editor@example.com', 'editor');
insert into t select 'tok_vi', token from public.create_sled_invitation(pg_temp.u('s1'), 'inv-viewer@example.com', 'viewer');
select pg_temp.as_user('26000000-0000-0000-0000-000000000002');
select public.accept_sled_invitation(pg_temp.v('tok_ed'));
select pg_temp.as_user('26000000-0000-0000-0000-000000000003');
select public.accept_sled_invitation(pg_temp.v('tok_vi'));
select pg_temp.as_user('26000000-0000-0000-0000-000000000004');
insert into t select 'xsled', public.create_sled('Lynx', 'Rave', 2020, 0, 0)::text;
with l as (insert into public.part_locations (name) values ('X shelf') returning id) insert into t select 'xloc', id::text from l;
with i as (insert into public.sled_issues (sled_id, title) values (pg_temp.u('xsled'), 'X issue') returning id) insert into t select 'xissue', id::text from i;
insert into t select 'xentry', public.save_maintenance_entry(gen_random_uuid(), pg_temp.u('xsled'), current_date, 'X service') ->> 'entry_id';

select pg_temp.as_user('26000000-0000-0000-0000-000000000001');
with l as (insert into public.part_locations (name, description) values ('Shelf A', 'Left wall') returning id)
  insert into t select 'shelf', id::text from l;
with l as (insert into public.part_locations (name) values ('Trailer box') returning id) insert into t select 'trailer', id::text from l;

-- ---------------------------------------------------------------------------
-- Locations
-- ---------------------------------------------------------------------------
select is((select owner_id from public.part_locations where id = pg_temp.u('shelf')), '26000000-0000-0000-0000-000000000001'::uuid,
  'a location belongs to the signed-in user');
select throws_ok($$ insert into public.part_locations (name) values ('  shelf a ') $$, '23505', null,
  'location names are unique per owner, ignoring case and outer spaces');
select is((select count(*)::int from public.part_locations), 2, 'an owner sees only their own locations');

-- ---------------------------------------------------------------------------
-- Saving parts: numbers, compatibility, initial stock, idempotency
-- ---------------------------------------------------------------------------
insert into t select 'key_belt', gen_random_uuid()::text;
insert into t select 'belt_res', public.save_part(pg_temp.u('key_belt'),
  '{"name": "Drive belt", "manufacturer": "Gates", "category": "Drivetrain", "condition": "new", "unit_price": 189.99, "min_quantity": 1}',
  '[{"number": "3211180", "kind": "primary"}, {"number": "G-Force 25G4", "kind": "aftermarket"}]',
  array[pg_temp.u('s1')], '[{"year_from": 2019, "year_to": 2024, "make": "Polaris", "model": "RMK"}]',
  format('[{"location_id": "%s", "quantity": 2}, {"location_id": null, "quantity": 1}]', pg_temp.v('shelf'))::jsonb)::text;
insert into t select 'belt', (pg_temp.v('belt_res')::jsonb ->> 'part_id');
select is((pg_temp.v('belt_res')::jsonb ->> 'duplicate')::boolean, false, 'save_part creates a part');
select is((select count(*)::int from public.part_numbers where part_id = pg_temp.u('belt') and deleted_at is null), 2,
  'with its part numbers');
select is((select normalized from public.part_numbers where part_id = pg_temp.u('belt') and kind = 'aftermarket'), 'gforce25g4',
  'numbers are normalized: lower case, no spaces or hyphens');
select is((select number from public.part_numbers where part_id = pg_temp.u('belt') and kind = 'aftermarket'), 'G-Force 25G4',
  'and kept as entered');
select is((select count(*)::int from public.part_sled_fits where part_id = pg_temp.u('belt')), 1, 'with its compatible snowmobile');
select is((select make || ' ' || model || ' ' || year_from || '-' || year_to from public.part_vehicle_fits where part_id = pg_temp.u('belt')),
  'Polaris RMK 2019-2024', 'and its Year/Make/Model record');
select is(pg_temp.on_hand('belt'), 3.00, 'initial stock in two places: total 3');
select is(pg_temp.at('belt', null), 1.00, 'one of them unassigned');
select is(pg_temp.tx('belt', 'add'), 2, 'initial stock is in the history');
select is((public.save_part(pg_temp.u('key_belt'), '{"name": "Drive belt"}', null, null, null,
  '[{"location_id": null, "quantity": 5}]') ->> 'part_id')::uuid, pg_temp.u('belt'), 'a retried save returns the same part');
select is(pg_temp.on_hand('belt'), 3.00, 'and adds no stock');
select is((select count(*)::int from public.parts), 1, 'and creates no second part');
select is((select on_hand::text || ' ' || stock_status || ' ' || primary_number from public.part_inventory where id = pg_temp.u('belt')),
  '3.00 ok 3211180', 'part_inventory shows the total, status and primary number');

select throws_ok($$ select public.save_part(gen_random_uuid(), '{"name": "Two primaries"}',
  '[{"number": "A1", "kind": "primary"}, {"number": "A2", "kind": "primary"}]') $$, '22023', null,
  'a part has one primary number');
select throws_ok(format($$ select public.save_part(null, '{"id": "%s", "version": 1, "name": "Drive belt"}',
  '[{"number": "3211180", "kind": "primary"}, {"number": "32-111-80", "kind": "alternate"}]') $$, pg_temp.v('belt')), '23505', null,
  'the same number (in any form) can''t be listed twice on one part');
select throws_ok(format($$ select public.save_part(gen_random_uuid(), '{"name": "Fits X"}', null, array['%s'::uuid]) $$, pg_temp.v('xsled')),
  '42501', null, 'only the owner''s own snowmobiles can be listed as compatible');
select throws_ok($$ select public.save_part(gen_random_uuid(), '{"name": "Bad", "condition": "broken"}') $$, '23514', null,
  'condition is new, used or rebuilt');

-- A second part with the same number (aftermarket copy): allowed, never merged.
insert into t select 'belt2', public.save_part(gen_random_uuid(), '{"name": "Belt (used spare)", "condition": "used"}',
  '[{"number": "321-1180", "kind": "primary"}]') ->> 'part_id';
select is((select count(*)::int from public.parts), 2, 'a second part with the same number is created separately');
select is((select string_agg(part_name, ',' order by part_name) from public.find_part_matches(array['32 11 180'])),
  'Belt (used spare),Drive belt', 'matching ignores case, spaces and hyphens and finds both');
select is((select string_agg(matched_number || '=' || on_hand, ',' order by part_name) from public.find_part_matches(array['gforce-25g4'])),
  'G-Force 25G4=3.00', 'alternate and aftermarket numbers match too, with stock on hand');
select is((select count(*)::int from public.find_part_matches(array['3211181'])), 0, 'other numbers don''t match');

-- Editing: numbers diffed (removed ones go to Recently Deleted), version checked.
insert into t select 'belt_v', (select version::text from public.parts where id = pg_temp.u('belt'));
select lives_ok(format($$ select public.save_part(null, '{"id": "%s", "version": %s, "name": "Drive belt", "min_quantity": 3}',
  '[{"number": "3211180", "kind": "primary"}, {"number": "3211200", "kind": "superseded_by"}]', array[]::uuid[]) $$,
  pg_temp.v('belt'), pg_temp.v('belt_v')), 'a part is edited with its version');
select is((select string_agg(kind || ':' || number, ',' order by number) from public.part_numbers
           where part_id = pg_temp.u('belt') and deleted_at is null), 'primary:3211180,superseded_by:3211200',
  'part numbers are replaced as listed (supersession recorded)');
select is((select count(*)::int from public.part_sled_fits where part_id = pg_temp.u('belt') and deleted_at is null), 0,
  'compatible snowmobiles are replaced as listed');
select is((select count(*)::int from public.part_vehicle_fits where part_id = pg_temp.u('belt') and deleted_at is null), 1,
  'null keeps Year/Make/Model records unchanged');
select is((select stock_status from public.part_inventory where id = pg_temp.u('belt')), 'low', 'at the minimum: low stock (at or below)');
select throws_ok(format($$ select public.save_part(null, '{"id": "%s", "version": %s, "name": "Stale"}') $$,
  pg_temp.v('belt'), pg_temp.v('belt_v')), 'PT409', null, 'a stale edit is refused');

-- ---------------------------------------------------------------------------
-- Add, remove, transfer: never negative, idempotent, always balanced
-- ---------------------------------------------------------------------------
insert into t select 'k_add', gen_random_uuid()::text;
select is((public.adjust_part_stock(pg_temp.u('k_add'), pg_temp.u('belt'), 'add', 2, pg_temp.u('trailer'), 'purchased', 'Spring sale')
           ->> 'duplicate')::boolean, false, 'Add Stock to a location');
select is((public.adjust_part_stock(pg_temp.u('k_add'), pg_temp.u('belt'), 'add', 2, pg_temp.u('trailer'), 'purchased')
           ->> 'duplicate')::boolean, true, 'a retried Add Stock is recognized');
select is(pg_temp.on_hand('belt'), 5.00, 'and changes stock once');
select is((select reason || ' ' || notes from public.part_transactions where client_request_id = pg_temp.u('k_add')),
  'purchased Spring sale', 'the history keeps the reason and notes');
select throws_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'remove', 2.5, '%s') $$,
  pg_temp.v('belt'), pg_temp.v('shelf')), '23514', 'Not enough stock: 2 on hand at Shelf A.',
  'removing more than is at a location is refused');
select is(pg_temp.on_hand('belt'), 5.00, 'and changes nothing');
select throws_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'add', 0) $$, pg_temp.v('belt')), '22023', null,
  'zero quantities are refused');
select throws_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'add', -1) $$, pg_temp.v('belt')), '22023', null,
  'negative quantities are refused');
select throws_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'add', 1.005) $$, pg_temp.v('belt')), '22023', null,
  'quantities have at most two decimals');
select throws_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'add', 1, '%s') $$, pg_temp.v('belt'), pg_temp.v('xloc')),
  'P0002', null, 'stock can''t go to someone else''s location');
select lives_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'add', 1.5, null, 'other') $$, pg_temp.v('belt2')),
  'decimal quantities are allowed');
select lives_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'remove', 1.5, null, 'sold') $$, pg_temp.v('belt2')),
  'Remove Stock down to zero');
select is((select count(*)::int from public.part_stock where part_id = pg_temp.u('belt2')), 0, 'an empty stock row is removed');
select is((select count(*)::int from public.parts where id = pg_temp.u('belt2') and deleted_at is null), 1,
  'a part with zero quantity is kept');
select is((select stock_status from public.part_inventory where id = pg_temp.u('belt2')), 'out', 'and shown as out of stock');

insert into t select 'k_tr', gen_random_uuid()::text;
select lives_ok(format($$ select public.transfer_part_stock('%s', '%s', 2, '%s', null, 'Back to the shop') $$,
  pg_temp.v('k_tr'), pg_temp.v('belt'), pg_temp.v('trailer')), 'Transfer Location');
select lives_ok(format($$ select public.transfer_part_stock('%s', '%s', 2, '%s', null) $$,
  pg_temp.v('k_tr'), pg_temp.v('belt'), pg_temp.v('trailer')), 'a retried transfer is harmless');
select is(pg_temp.on_hand('belt'), 5.00, 'transfers never change the total');
select is(pg_temp.at('belt', 'trailer') || '/' || pg_temp.at('belt', null), '0/3.00', 'the stock moved once');
select throws_ok(format($$ select public.transfer_part_stock(gen_random_uuid(), '%s', 1, '%s', '%s') $$,
  pg_temp.v('belt'), pg_temp.v('shelf'), pg_temp.v('shelf')), '22023', null, 'a transfer needs two different locations');
select throws_ok(format($$ select public.transfer_part_stock(gen_random_uuid(), '%s', 9, '%s', null) $$,
  pg_temp.v('belt'), pg_temp.v('shelf')), '23514', null, 'a transfer can''t move more than is there');
select ok(pg_temp.balanced('belt') and pg_temp.balanced('belt2'), 'stock always equals its history');

-- Locations holding stock can't be deleted.
select throws_ok(format($$ update public.part_locations set deleted_at = now() where id = '%s' $$, pg_temp.v('shelf')), '23514', null,
  'a location that holds stock can''t be deleted');
select lives_ok(format($$ update public.part_locations set deleted_at = now() where id = '%s' $$, pg_temp.v('trailer')),
  'an empty location goes to Recently Deleted');
select throws_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'add', 1, '%s') $$, pg_temp.v('belt'), pg_temp.v('trailer')),
  'P0002', null, 'a deleted location takes no stock');
select lives_ok(format($$ update public.part_locations set deleted_at = null where id = '%s' $$, pg_temp.v('trailer')),
  'and can be restored');

-- Minimum stock.
select is((select stock_status from public.part_inventory where id = pg_temp.u('belt')), 'ok', 'above the minimum: ok');
select lives_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'remove', 2, null, 'installed') $$, pg_temp.v('belt')),
  'remove down to the minimum');
select is((select stock_status from public.part_inventory where id = pg_temp.u('belt')), 'low', 'at the minimum: low stock');

-- ---------------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------------
select lives_ok(format($$ insert into public.inventory_photos (part_id, path) select '%s', pg_temp.photo('%s') from generate_series(1, 6) $$,
  pg_temp.v('belt'), '26000000-0000-0000-0000-000000000001'), 'six photos on a part');
select throws_ok(format($$ insert into public.inventory_photos (part_id, path) values ('%s', pg_temp.photo('%s')) $$,
  pg_temp.v('belt'), '26000000-0000-0000-0000-000000000001'), '23514', null, 'a seventh is refused');
select lives_ok(format($$ insert into public.inventory_photos (location_id, path) values ('%s', pg_temp.photo('%s')) $$,
  pg_temp.v('shelf'), '26000000-0000-0000-0000-000000000001'), 'locations have photos too');
select throws_ok(format($$ insert into public.inventory_photos (location_id, path) values ('%s', pg_temp.photo('%s')) $$,
  pg_temp.v('trailer'), '26000000-0000-0000-0000-000000000004'), '23514', null, 'a photo must be in the owner''s own folder');
select throws_ok(format($$ insert into public.inventory_photos (part_id, location_id, path) values ('%s', '%s', pg_temp.photo('%s')) $$,
  pg_temp.v('belt2'), pg_temp.v('trailer'), '26000000-0000-0000-0000-000000000001'), '23514', null,
  'a photo belongs to a part or a location, not both');

-- ---------------------------------------------------------------------------
-- Privacy: other owners and people the sled is shared with see no inventory
-- ---------------------------------------------------------------------------
select pg_temp.as_user('26000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.parts) + (select count(*)::int from public.part_stock)
          + (select count(*)::int from public.part_transactions) + (select count(*)::int from public.part_numbers)
          + (select count(*)::int from public.inventory_photos), 0, 'another owner sees none of it');
select is((select count(*)::int from public.find_part_matches(array['3211180'])), 0, 'and matches none of it');
select throws_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'remove', 1) $$, pg_temp.v('belt')),
  'P0002', null, 'and can''t change its stock');
select throws_ok(format($$ insert into public.part_numbers (part_id, number) values ('%s', 'X1') $$, pg_temp.v('belt')),
  '23503', null, 'or add numbers to its parts');
select is((select count(*)::int from public.audit_log where library_owner_id = '26000000-0000-0000-0000-000000000001'), 0,
  'or read its history');
select pg_temp.as_user('26000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.parts) + (select count(*)::int from public.part_stock)
          + (select count(*)::int from public.part_locations), 0, 'an editor of a shared sled sees no inventory');
select pg_temp.as_user('26000000-0000-0000-0000-000000000001');
select ok((select count(*)::int from public.audit_log where table_name = 'parts' and record_id = pg_temp.u('belt')) >= 2,
  'the owner reads the part''s audit history');

-- ---------------------------------------------------------------------------
-- Shopping list and receiving
-- ---------------------------------------------------------------------------
with i as (insert into public.shopping_items (part_id, name, part_number, quantity) values (pg_temp.u('belt'), 'Drive belt', '3211180', 4)
           returning id) insert into t select 'shop', id::text from i;
select is((select status from public.shopping_items where id = pg_temp.u('shop')), 'need_to_order', 'a new item needs ordering');
update public.shopping_items set status = 'ordered' where id = pg_temp.u('shop');
select is((select ordered_on from public.shopping_items where id = pg_temp.u('shop')), current_date, 'ordering records the date');
insert into t select 'k_rcv', gen_random_uuid()::text;
insert into t select 'shop_v', (select version::text from public.shopping_items where id = pg_temp.u('shop'));
select is((public.receive_shopping_item(pg_temp.u('k_rcv'), pg_temp.u('shop'), pg_temp.v('shop_v')::int, 1, 'stock', null, pg_temp.u('trailer'))
           ->> 'status'), 'ordered', 'a partial delivery keeps the item on order');
select is((public.receive_shopping_item(pg_temp.u('k_rcv'), pg_temp.u('shop'), pg_temp.v('shop_v')::int, 1, 'stock', null, pg_temp.u('trailer'))
           ->> 'duplicate')::boolean, true, 'a retried receipt is recognized');
select is(pg_temp.at('belt', 'trailer'), 1.00, 'and received into stock once, at the chosen location');
select is((select count(*)::int from public.part_transactions where shopping_item_id = pg_temp.u('shop') and kind = 'receive'), 1,
  'the receipt is in the history, linked to the item');
update t set v = (select version::text from public.shopping_items where id = pg_temp.u('shop')) where k = 'shop_v';
select throws_ok(format($$ select public.receive_shopping_item(gen_random_uuid(), '%s', %s, 4, 'stock') $$,
  pg_temp.v('shop'), pg_temp.v('shop_v')), '23514', null, 'more than is still expected is refused');
select throws_ok(format($$ select public.receive_shopping_item(gen_random_uuid(), '%s', %s, 1, 'stock') $$,
  pg_temp.v('shop'), pg_temp.v('shop_v')::int - 1), 'PT409', null, 'a stale receipt is refused');
select is((public.receive_shopping_item(gen_random_uuid(), pg_temp.u('shop'), pg_temp.v('shop_v')::int, 3, 'installed') ->> 'status'),
  'received', 'the rest installed immediately: received');
select is(pg_temp.on_hand('belt'), 4.00, 'installed immediately adds no stock');
select is((select quantity_received || ' ' || received_on from public.shopping_items where id = pg_temp.u('shop')),
  '4.00 ' || current_date, 'the item records what was received and when');
update t set v = (select version::text from public.shopping_items where id = pg_temp.u('shop')) where k = 'shop_v';
select throws_ok(format($$ select public.receive_shopping_item(gen_random_uuid(), '%s', %s, 1, 'stock') $$,
  pg_temp.v('shop'), pg_temp.v('shop_v')), '23514', null, 'a received item can''t be received again');
-- An item without a part: received into a part created for it.
with i as (insert into public.shopping_items (name, quantity) values ('Spark plug BR9ECS', 2) returning id)
  insert into t select 'shop2', id::text from i;
select throws_ok(format($$ select public.receive_shopping_item(gen_random_uuid(), '%s', 1, 2, 'stock') $$, pg_temp.v('shop2')),
  '22023', null, 'receiving into stock needs a part');
insert into t select 'plug', public.save_part(gen_random_uuid(), '{"name": "Spark plug", "min_quantity": 4}', '[{"number": "BR9ECS", "kind": "primary"}]') ->> 'part_id';
select is((public.receive_shopping_item(gen_random_uuid(), pg_temp.u('shop2'), 1, 2, 'stock', pg_temp.u('plug'), pg_temp.u('shelf')) ->> 'status'),
  'received', 'received into a new part');
select is((select part_id from public.shopping_items where id = pg_temp.u('shop2')), pg_temp.u('plug'), 'which the item now links to');
select throws_ok(format($$ insert into public.shopping_items (name, quantity, issue_id) values ('X', 1, '%s') $$, pg_temp.v('xissue')),
  '42501', null, 'a shopping item links only to the owner''s own issues');

-- ---------------------------------------------------------------------------
-- Service records: deduct in the same transaction, never twice
-- ---------------------------------------------------------------------------
-- Unchanged without inventory lines.
insert into t select 'e_plain', public.save_maintenance_entry(gen_random_uuid(), pg_temp.u('s1'), current_date, 'Plain service',
  p_parts => '[{"name": "Oil", "quantity": 2, "unit_cost": 12.5}]') ->> 'entry_id';
select is((select total_cost from public.maintenance_entry_costs where entry_id = pg_temp.u('e_plain')), 25.00::numeric,
  'a record without inventory lines saves and totals as before');
select is((select count(*)::int from public.part_transactions where entry_id = pg_temp.u('e_plain')), 0, 'and touches no stock');

insert into t select 'k_svc', gen_random_uuid()::text;
insert into t select 'svc', public.save_maintenance_entry(pg_temp.u('k_svc'), pg_temp.u('s1'), current_date, 'Belt change',
  p_parts => format('[{"name": "Drive belt", "part_number": "3211180", "quantity": 1, "unit_cost": 189.99, "part_id": "%s", "location_id": "%s", "deduct": true},
                      {"name": "Spark plug", "quantity": 2, "unit_cost": 9, "part_id": "%s", "location_id": "%s", "deduct": true},
                      {"name": "Zip ties", "quantity": 4}]',
                    pg_temp.v('belt'), pg_temp.v('shelf'), pg_temp.v('plug'), pg_temp.v('shelf'))::jsonb) ->> 'entry_id';
select is(pg_temp.at('belt', 'shelf') || '/' || pg_temp.at('plug', 'shelf'), '1.00/0', 'completing a service record deducts its inventory lines');
select is((select count(*)::int from public.part_transactions t join public.maintenance_entry_parts p on p.id = t.entry_part_id
           where t.entry_id = pg_temp.u('svc') and t.kind = 'install' and p.part_id = t.part_id), 2,
  'each deduction is linked to its part line');
select is((select count(*)::int from public.maintenance_entry_parts where entry_id = pg_temp.u('svc') and part_id is null), 1,
  'manual part lines still work');
select is((select parts_cost from public.maintenance_entry_costs where entry_id = pg_temp.u('svc')), 207.99::numeric,
  'the installed parts count once, as part lines (receiving and adding stock are never expenses)');
select is((public.save_maintenance_entry(pg_temp.u('k_svc'), pg_temp.u('s1'), current_date, 'Belt change',
  p_parts => format('[{"name": "Drive belt", "quantity": 1, "part_id": "%s", "location_id": "%s", "deduct": true}]',
                    pg_temp.v('belt'), pg_temp.v('shelf'))::jsonb) ->> 'duplicate')::boolean, true, 'a retried completion is recognized');
select is(pg_temp.at('belt', 'shelf'), 1.00, 'and deducts nothing again');

select throws_ok(format($$ select public.save_maintenance_entry(gen_random_uuid(), '%s', current_date, 'Too many',
  p_parts => '[{"name": "Drive belt", "quantity": 5, "part_id": "%s", "location_id": "%s", "deduct": true}]') $$,
  pg_temp.v('s1'), pg_temp.v('belt'), pg_temp.v('shelf')), '23514', null, 'not enough stock refuses the whole record');
select is((select count(*)::int from public.maintenance_entries where title = 'Too many'), 0, 'nothing is saved');
select throws_ok(format($$ select public.save_maintenance_entry(gen_random_uuid(), '%s', current_date, 'Manual deduct',
  p_parts => '[{"name": "Something", "deduct": true}]') $$, pg_temp.v('s1')), '22023', null, 'only inventory lines can be deducted');
select throws_ok(format($$ select public.save_maintenance_entry(gen_random_uuid(), '%s', current_date, 'Planned', p_completed => false,
  p_parts => '[{"name": "Drive belt", "part_id": "%s", "deduct": true}]') $$, pg_temp.v('s1'), pg_temp.v('belt')), '22023', null,
  'parts are deducted only for completed work');
select lives_ok(format($$ select public.save_maintenance_entry(gen_random_uuid(), '%s', current_date, 'Linked, not deducted',
  p_parts => '[{"name": "Drive belt", "part_id": "%s"}]') $$, pg_temp.v('s1'), pg_temp.v('belt')),
  'a line can link to a part without deducting');
select is(pg_temp.on_hand('belt'), 3.00, 'which changes no stock');

select pg_temp.as_user('26000000-0000-0000-0000-000000000002');
select throws_ok(format($$ select public.save_maintenance_entry(gen_random_uuid(), '%s', current_date, 'Editor',
  p_parts => '[{"name": "Drive belt", "part_id": "%s"}]') $$, pg_temp.v('s1'), pg_temp.v('belt')), '42501', null,
  'an editor of a shared sled can''t use the owner''s inventory');
select lives_ok(format($$ select public.save_maintenance_entry(gen_random_uuid(), '%s', current_date, 'Editor manual',
  p_parts => '[{"name": "Grease", "quantity": 1}]') $$, pg_temp.v('s1')), 'but still records manual parts');
select pg_temp.as_user('26000000-0000-0000-0000-000000000001');
select throws_ok(format($$ select private.inventory_install('%s', null, 1, current_date, '%s', null, null, null, 0) $$,
  pg_temp.v('belt'), pg_temp.v('xentry')), 'P0002', null, 'a deduction can''t be linked to another owner''s service record');
select throws_ok(format($$ select private.inventory_install('%s', null, 1, current_date, null, null, '%s', null, 0) $$,
  pg_temp.v('belt'), pg_temp.v('xissue')), 'P0002', null, 'or to another owner''s issue');

-- ---------------------------------------------------------------------------
-- Delete with return, restore with deduct again (each at most once)
-- ---------------------------------------------------------------------------
select is((public.delete_service_record(pg_temp.u('svc'), (select version from public.maintenance_entries where id = pg_temp.u('svc')), true)
           ->> 'returned')::int, 2, 'deleting a record can return its deducted parts');
select is(pg_temp.at('belt', 'shelf') || '/' || pg_temp.at('plug', 'shelf'), '2.00/2.00', 'back where they came from');
select ok((select deleted_at is not null from public.maintenance_entries where id = pg_temp.u('svc')), 'the record is in Recently Deleted');
select is((public.delete_service_record(pg_temp.u('svc'), 0, true) ->> 'returned')::int, 0, 'a repeated return returns nothing');
select is(pg_temp.on_hand('belt'), 4.00, 'stock is returned once');
select is((public.restore_service_record(pg_temp.u('svc'), true) ->> 'deducted')::int, 2, 'restoring can deduct the parts again');
select is(pg_temp.at('belt', 'shelf') || '/' || pg_temp.at('plug', 'shelf'), '1.00/0', 'stock is deducted again');
select ok((select deleted_at is null from public.maintenance_entries where id = pg_temp.u('svc')), 'the record is restored');
select is((public.restore_service_record(pg_temp.u('svc'), true) ->> 'deducted')::int, 0, 'a repeated deduction deducts nothing');
select is((public.delete_service_record(pg_temp.u('svc'), (select version from public.maintenance_entries where id = pg_temp.u('svc')), false)
           ->> 'returned')::int, 0, 'deleting without returning changes no stock');
select is(pg_temp.on_hand('belt'), 3.00, 'stock unchanged');
select is((public.restore_service_record(pg_temp.u('svc'), false) ->> 'deducted')::int, 0, 'restoring without deducting changes no stock');
select is((public.delete_service_record(pg_temp.u('svc'), (select version from public.maintenance_entries where id = pg_temp.u('svc')), true)
           ->> 'returned')::int, 2, 'the second deductions can be returned (once) later');
select ok(pg_temp.balanced('belt') and pg_temp.balanced('plug'), 'stock still equals its history');
-- Not enough stock to deduct again: the restore is refused, nothing changes.
select lives_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'remove', 2, '%s', 'sold') $$, pg_temp.v('plug'), pg_temp.v('shelf')),
  'the returned plugs are sold');
select throws_ok(format($$ select public.restore_service_record('%s', true) $$, pg_temp.v('svc')), '23514', null,
  'deducting again without enough stock is refused');
select ok((select deleted_at is not null from public.maintenance_entries where id = pg_temp.u('svc')), 'and the record stays deleted');

-- ---------------------------------------------------------------------------
-- Issues: Parts Needed, availability, resolve with deduction
-- ---------------------------------------------------------------------------
with i as (insert into public.sled_issues (sled_id, title, priority) values (pg_temp.u('s1'), 'Belt glazed', 'high') returning id)
  insert into t select 'issue', id::text from i;
insert into public.issue_parts_needed (issue_id, name, part_number, quantity, position) values
  (pg_temp.u('issue'), 'Drive belt', '32-111-80', 2, 0),
  (pg_temp.u('issue'), 'Spark plug', 'br9 ecs', 4, 1),
  (pg_temp.u('issue'), 'Idler wheel', 'IW-1', 1, 2);
select is((select sled_id from public.issue_parts_needed where name = 'Idler wheel'), pg_temp.u('s1'), 'a needed part belongs to the issue''s sled');
select is((select string_agg(status || ':' || on_hand, ',' order by status) from public.issue_parts_availability(pg_temp.u('issue'))),
  'out:0,out:0,sufficient:4.00', 'availability: belts sufficient (two matching parts), plugs and idler out');
select is((select jsonb_array_length(matches) from public.issue_parts_availability(pg_temp.u('issue'))
           where needed_id = (select id from public.issue_parts_needed where name = 'Drive belt')), 2,
  'matched by number in any form, with each part''s stock');
select lives_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'add', 1, '%s') $$, pg_temp.v('plug'), pg_temp.v('shelf')),
  'a plug is bought');
select is((select status from public.issue_parts_availability(pg_temp.u('issue'))
           where needed_id = (select id from public.issue_parts_needed where name = 'Spark plug')), 'partial',
  'availability is live: plugs partial');

select pg_temp.as_user('26000000-0000-0000-0000-000000000002');
select lives_ok(format($$ insert into public.issue_parts_needed (issue_id, name) values ('%s', 'Editor line') $$, pg_temp.v('issue')),
  'an editor of the shared sled can add Parts Needed');
select is((select count(*)::int from public.issue_parts_needed where issue_id = pg_temp.u('issue')), 4, 'and sees them');
select is((select count(*)::int from public.issue_parts_availability(pg_temp.u('issue')) where jsonb_array_length(matches) > 0), 0,
  'but never sees the owner''s stock');
select pg_temp.as_user('26000000-0000-0000-0000-000000000003');
select throws_ok(format($$ insert into public.issue_parts_needed (issue_id, name) values ('%s', 'Viewer line') $$, pg_temp.v('issue')),
  '42501', null, 'a viewer can''t add Parts Needed');
select pg_temp.as_user('26000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.issue_parts_needed), 0, 'someone the sled isn''t shared with sees none');
select pg_temp.as_user('26000000-0000-0000-0000-000000000001');

update public.sled_issues set deleted_at = now() where id = pg_temp.u('issue');
select is((select count(*)::int from public.issue_parts_needed where issue_id = pg_temp.u('issue') and deleted_at is null), 0,
  'deleting the issue deletes its Parts Needed');
update public.sled_issues set deleted_at = null where id = pg_temp.u('issue');
select is((select count(*)::int from public.issue_parts_needed where issue_id = pg_temp.u('issue') and deleted_at is null), 4,
  'restoring it restores them');

insert into t select 'k_res', gen_random_uuid()::text;
select is((public.resolve_issue_with_parts(pg_temp.u('k_res'), pg_temp.u('issue'),
  (select version from public.sled_issues where id = pg_temp.u('issue')), current_date, 'New belt',
  null, format('[{"part_id": "%s", "location_id": "%s", "quantity": 1}]', pg_temp.v('belt'), pg_temp.v('shelf'))::jsonb) ->> 'deducted')::int,
  1, 'resolving an issue deducts the confirmed parts');
select is((select status from public.sled_issues where id = pg_temp.u('issue')), 'resolved', 'and resolves it');
select is((public.resolve_issue_with_parts(pg_temp.u('k_res'), pg_temp.u('issue'), 1, current_date, 'New belt', null,
  format('[{"part_id": "%s", "location_id": "%s", "quantity": 1}]', pg_temp.v('belt'), pg_temp.v('shelf'))::jsonb) ->> 'duplicate')::boolean,
  true, 'a retried resolve is recognized');
select is((select count(*)::int from public.part_transactions where issue_id = pg_temp.u('issue') and kind = 'install'), 1,
  'and deducts once, linked to the issue');

-- ---------------------------------------------------------------------------
-- CSV import: all or nothing, locations by name, idempotent
-- ---------------------------------------------------------------------------
insert into t select 'k_imp', gen_random_uuid()::text;
select is(public.import_parts(pg_temp.u('k_imp'), format('[
    {"name": "Carbide runner", "part_number": "CR-6", "manufacturer": "Woody''s", "condition": "New", "quantity": "4", "location": "shelf A"},
    {"name": "Hyfax", "part_number": "HY 1", "quantity": "2", "location": "Bin 9"},
    {"part_id": "%s", "quantity": "1"},
    {"name": "No stock yet"}]', pg_temp.v('plug'))::jsonb) - 'duplicate',
  '{"created": 3, "stocked": 3, "locations_created": 1}'::jsonb, 'an import creates parts, adds stock and creates missing locations');
select is((select string_agg(l.name || '=' || s.quantity, ',' order by l.name) from public.part_stock s
           join public.parts p on p.id = s.part_id join public.part_locations l on l.id = s.location_id
           where p.name in ('Carbide runner', 'Hyfax')), 'Bin 9=2.00,Shelf A=4.00', 'locations are matched by name, ignoring case');
select is((select condition from public.parts where name = 'Carbide runner'), 'new', 'values are normalized');
select is((public.import_parts(pg_temp.u('k_imp'), '[{"name": "Again"}]') ->> 'duplicate')::boolean, true, 'a retried import is recognized');
select is((select count(*)::int from public.parts where name in ('Carbide runner', 'Again')), 1, 'and imports nothing twice');
select throws_ok($$ select public.import_parts(gen_random_uuid(), '[{"name": "Good row", "quantity": "1"}, {"name": "Bad row", "quantity": "-2"}]') $$,
  '22023', null, 'an invalid row refuses the whole import');
select is((select count(*)::int from public.parts where name = 'Good row'), 0, 'nothing of it is saved');

-- ---------------------------------------------------------------------------
-- Review findings (2026-12-07)
-- ---------------------------------------------------------------------------
-- 1. An older receiving request retried after later partial deliveries
--    (installed immediately and into stock) is recognized, never received again.
with i as (insert into public.shopping_items (part_id, name, quantity, status) values (pg_temp.u('belt'), 'Belt batch', 6, 'ordered')
           returning id) insert into t select 'shop3', id::text from i;
insert into t select 'r1', gen_random_uuid()::text;
insert into t select 'r2', gen_random_uuid()::text;
insert into t select 'shop3_v1', (select version::text from public.shopping_items where id = pg_temp.u('shop3'));
insert into t select 'belt_before', pg_temp.on_hand('belt')::text;
select is((public.receive_shopping_item(pg_temp.u('r1'), pg_temp.u('shop3'), pg_temp.v('shop3_v1')::int, 2, 'installed') ->> 'duplicate')::boolean,
  false, 'first partial delivery: installed immediately');
insert into t select 'shop3_v2', (select version::text from public.shopping_items where id = pg_temp.u('shop3'));
select is((public.receive_shopping_item(pg_temp.u('r2'), pg_temp.u('shop3'), pg_temp.v('shop3_v2')::int, 1, 'stock', null, pg_temp.u('shelf'))
           ->> 'duplicate')::boolean, false, 'second partial delivery: into stock');
select is((public.receive_shopping_item(pg_temp.u('r1'), pg_temp.u('shop3'), pg_temp.v('shop3_v1')::int, 2, 'installed') ->> 'duplicate')::boolean,
  true, 'the older installed-immediately request, retried as sent, is recognized');
select is((public.receive_shopping_item(pg_temp.u('r1'), pg_temp.u('shop3'),
           (select version from public.shopping_items where id = pg_temp.u('shop3')), 2, 'installed') ->> 'duplicate')::boolean,
  true, 'and also when retried with the current version (after a reload)');
select is((public.receive_shopping_item(pg_temp.u('r2'), pg_temp.u('shop3'),
           (select version from public.shopping_items where id = pg_temp.u('shop3')), 1, 'stock', null, pg_temp.u('shelf')) ->> 'duplicate')::boolean,
  true, 'an older into-stock request retried after a reload is recognized too');
select is((select quantity_received from public.shopping_items where id = pg_temp.u('shop3')), 3.00::numeric,
  'the item counts each delivery once (2 + 1)');
select is(pg_temp.on_hand('belt') - pg_temp.v('belt_before')::numeric, 1.00::numeric, 'and stock rose once, by the into-stock delivery only');

-- 3. Returning and deducting again: only the owner, only in the right state,
--    any number of delete/restore cycles stay balanced.
select lives_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'add', 2, '%s', 'purchased') $$, pg_temp.v('belt'), pg_temp.v('shelf')),
  'stock for the cycle test');
insert into t select 'svc2', public.save_maintenance_entry(gen_random_uuid(), pg_temp.u('s1'), current_date, 'Belt again',
  p_parts => format('[{"name": "Drive belt", "quantity": 1, "part_id": "%s", "location_id": "%s", "deduct": true}]',
                    pg_temp.v('belt'), pg_temp.v('shelf'))::jsonb) ->> 'entry_id';
insert into t select 'belt_cycle', pg_temp.on_hand('belt')::text;
select throws_ok(format($$ select private.inventory_return_entry('%s') $$, pg_temp.v('svc2')), '55000', null,
  'parts of an active service record can''t be returned');
select is(private.inventory_rededuct_entry(pg_temp.u('svc2')), 0, 'an active record with nothing returned has nothing to deduct again');
select is((public.delete_service_record(pg_temp.u('svc2'), (select version from public.maintenance_entries where id = pg_temp.u('svc2')), false)
           ->> 'returned')::int, 0, 'deleted without returning');
select throws_ok(format($$ select private.inventory_rededuct_entry('%s') $$, pg_temp.v('svc2')), '55000', null,
  'parts of a deleted service record can''t be deducted again');
select pg_temp.as_user('26000000-0000-0000-0000-000000000002');
select throws_ok(format($$ select private.inventory_return_entry('%s') $$, pg_temp.v('svc2')), '42501', null,
  'an editor of the shared sled can''t return the owner''s parts');
select throws_ok(format($$ select public.restore_service_record('%s', true) $$, pg_temp.v('svc2')), '42501', null,
  'or deduct them again');
select pg_temp.as_user('26000000-0000-0000-0000-000000000004');
select throws_ok(format($$ select private.inventory_return_entry('%s') $$, pg_temp.v('svc2')), '42501', null,
  'nor can another owner');
select pg_temp.as_user('26000000-0000-0000-0000-000000000001');
select is(public.restore_service_record(pg_temp.u('svc2'), true) ->> 'deducted', '0', 'restore: nothing was returned, so nothing to deduct');
select is(public.delete_service_record(pg_temp.u('svc2'), (select version from public.maintenance_entries where id = pg_temp.u('svc2')), true) ->> 'returned',
  '1', 'then delete and return');
select is(pg_temp.on_hand('belt') - pg_temp.v('belt_cycle')::numeric, 1.00::numeric, 'the deduction is back in stock');
select is(public.restore_service_record(pg_temp.u('svc2'), true) ->> 'deducted', '1', 'cycle 2: restore and deduct again');
select is(public.delete_service_record(pg_temp.u('svc2'), (select version from public.maintenance_entries where id = pg_temp.u('svc2')), true) ->> 'returned',
  '1', 'cycle 2: delete and return');
select is(public.restore_service_record(pg_temp.u('svc2'), true) ->> 'deducted', '1', 'cycle 3: restore and deduct again');
select is(public.delete_service_record(pg_temp.u('svc2'), (select version from public.maintenance_entries where id = pg_temp.u('svc2')), true) ->> 'returned',
  '1', 'cycle 3: delete and return');
select is(public.delete_service_record(pg_temp.u('svc2'), 0, true) ->> 'returned', '0', 'a repeated delete returns nothing');
select is(pg_temp.on_hand('belt') - pg_temp.v('belt_cycle')::numeric, 1.00::numeric, 'after three cycles, exactly one belt is back');
select ok(pg_temp.balanced('belt'), 'and stock still equals its history');

-- 4. An issue resolved with a service record that deducted parts can't
--    deduct them again; a resolved issue can't be resolved (and deducted) twice.
with i as (insert into public.sled_issues (sled_id, title) values (pg_temp.u('s1'), 'Belt slipping') returning id)
  insert into t select 'issue2', id::text from i;
insert into t select 'svc3', public.save_maintenance_entry(gen_random_uuid(), pg_temp.u('s1'), current_date, 'Fixed slipping belt',
  p_parts => format('[{"name": "Drive belt", "quantity": 1, "part_id": "%s", "location_id": "%s", "deduct": true}]',
                    pg_temp.v('belt'), pg_temp.v('shelf'))::jsonb) ->> 'entry_id';
insert into t select 'belt_issue', pg_temp.on_hand('belt')::text;
select throws_ok(format($$ select public.resolve_issue_with_parts(gen_random_uuid(), '%s', 1, current_date, null, '%s',
  '[{"part_id": "%s", "location_id": "%s", "quantity": 1}]') $$, pg_temp.v('issue2'), pg_temp.v('svc3'), pg_temp.v('belt'), pg_temp.v('shelf')),
  '22023', null, 'resolving with a service record refuses extra deductions (the record already deducted its parts)');
select is((select status from public.sled_issues where id = pg_temp.u('issue2')), 'open', 'nothing changed: the issue is still open');
select is((public.resolve_issue_with_parts(gen_random_uuid(), pg_temp.u('issue2'), 1, current_date, null, pg_temp.u('svc3')) ->> 'deducted')::int,
  0, 'resolving with the service record alone deducts nothing');
select throws_ok(format($$ select public.resolve_issue_with_parts(gen_random_uuid(), '%s', %s, current_date, null, null,
  '[{"part_id": "%s", "location_id": "%s", "quantity": 1}]') $$, pg_temp.v('issue2'),
  (select version from public.sled_issues where id = pg_temp.u('issue2')), pg_temp.v('belt'), pg_temp.v('shelf')),
  '55000', null, 'a resolved issue can''t be resolved again with more deductions');
select is(pg_temp.on_hand('belt'), pg_temp.v('belt_issue')::numeric, 'the belt was deducted once, by the service record');

-- ---------------------------------------------------------------------------
-- Recently Deleted for parts
-- ---------------------------------------------------------------------------
update public.parts set deleted_at = now() where id = pg_temp.u('belt2');
select throws_ok(format($$ select public.adjust_part_stock(gen_random_uuid(), '%s', 'add', 1) $$, pg_temp.v('belt2')), '42501', null,
  'a deleted part''s stock can''t change');
select is((select count(*)::int from public.find_part_matches(array['3211180'])), 1, 'and it no longer matches');
update public.parts set deleted_at = null where id = pg_temp.u('belt2');
select is((select count(*)::int from public.find_part_matches(array['3211180'])), 2, 'restored, it matches again');

select * from finish();
rollback;
