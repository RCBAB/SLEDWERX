-- Tests for migration 20261223090000_trip_checklists: owner-only checklists
-- and templates, optional categories, copying (start from a template, save as
-- a template, duplicate) without links back to the source, order, checked
-- dates, limits, permanent deletes and the cleanup registry.
-- Everything runs in one transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(79);

insert into auth.users (id, email, email_confirmed_at) values
  ('e1111111-1111-1111-1111-111111111122', 'tc-owner@example.com', now()),
  ('e2222222-2222-2222-2222-222222222222', 'tc-other@example.com', now());

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update on t to authenticated, anon;
create function pg_temp.v(p_k text) returns uuid language sql stable as $$ select v::uuid from t where k = p_k $$;
grant execute on function pg_temp.v(text) to authenticated, anon;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated, anon;
-- One checklist's contents as text: category, label, notes, checked, in order.
create function pg_temp.contents(p_id uuid) returns text language sql stable security definer as $$
  select string_agg(coalesce(k.name, '-') || '/' || i.label || '/' || coalesce(i.notes, '') || '/' || i.checked, ', '
                    order by coalesce(k.position, -1), i.position)
  from public.checklist_items i left join public.checklist_categories k on k.id = i.category_id
  where i.checklist_id = p_id;
$$;
grant execute on function pg_temp.contents(uuid) to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------
select has_table('public', 'checklists', 'checklists exists');
select has_table('public', 'checklist_categories', 'checklist_categories exists');
select has_table('public', 'checklist_items', 'checklist_items exists');
select ok((select bool_and(relrowsecurity) from pg_class
           where oid in ('public.checklists'::regclass, 'public.checklist_categories'::regclass, 'public.checklist_items'::regclass)),
          'row level security is on for all three tables');
select is_empty($$ select table_name from information_schema.role_table_grants
  where grantee = 'anon' and table_name like 'checklist%' $$, 'anonymous users have no privileges');
select is_empty($$ select table_name from information_schema.role_table_grants
  where grantee = 'authenticated' and table_name like 'checklist%' and privilege_type in ('DELETE', 'TRUNCATE') $$,
  'signed-in users cannot hard-delete checklists directly');
select is((select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name like 'checklist%' and column_name = 'deleted_at'),
          0, 'no Recently Deleted columns (deletes are permanent)');
select is(private.cleanup_registry_problems(), '{}'::text[], 'the cleanup registry stays complete');

-- ---------------------------------------------------------------------------
-- A template with categories, items and an uncategorized item
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('e1111111-1111-1111-1111-111111111122');

insert into t values ('tpl', (select gen_random_uuid()::text));
insert into checklists (id, kind, name, owner_id)
values (pg_temp.v('tpl'), 'template', 'Weekend ride', 'e2222222-2222-2222-2222-222222222222');
select is((select owner_id from checklists where id = pg_temp.v('tpl')),
          'e1111111-1111-1111-1111-111111111122'::uuid, 'the owner is always the signed-in user');

with x as (insert into checklist_categories (checklist_id, name) values (pg_temp.v('tpl'), 'Gear') returning id) insert into t select 'gear', id::text from x;
with x as (insert into checklist_categories (checklist_id, name) values (pg_temp.v('tpl'), 'Tools') returning id) insert into t select 'tools', id::text from x;
select results_eq($$ select name, position from checklist_categories where checklist_id = pg_temp.v('tpl') order by position $$,
                  $$ values ('Gear'::text, 0), ('Tools'::text, 1) $$, 'new categories go to the end');
select is((select owner_id from checklist_categories where id = pg_temp.v('gear')),
          'e1111111-1111-1111-1111-111111111122'::uuid, 'a category belongs to the checklist owner');

with x as (insert into checklist_items (checklist_id, category_id, label, notes)
  values (pg_temp.v('tpl'), pg_temp.v('gear'), 'Helmet', 'Check the visor') returning id) insert into t select 'helmet', id::text from x;
with x as (insert into checklist_items (checklist_id, category_id, label)
  values (pg_temp.v('tpl'), pg_temp.v('gear'), 'Gloves') returning id) insert into t select 'gloves', id::text from x;
with x as (insert into checklist_items (checklist_id, category_id, label)
  values (pg_temp.v('tpl'), pg_temp.v('tools'), 'Spare plugs') returning id) insert into t select 'plugs', id::text from x;
with x as (insert into checklist_items (checklist_id, label)
  values (pg_temp.v('tpl'), 'Phone charger') returning id) insert into t select 'phone', id::text from x;
select results_eq($$ select label, position from checklist_items where checklist_id = pg_temp.v('tpl') order by position $$,
                  $$ values ('Helmet'::text, 0), ('Gloves'::text, 1), ('Spare plugs'::text, 2), ('Phone charger'::text, 3) $$,
                  'new items go to the end; categories are optional');
select is(pg_temp.contents(pg_temp.v('tpl')),
          '-/Phone charger//false, Gear/Helmet/Check the visor/false, Gear/Gloves//false, Tools/Spare plugs//false',
          'the template has its categories, items and notes');

-- Rules
select throws_ok($$ insert into checklists (kind) values ('template') $$, '23514', null, 'a template needs a name');
select throws_ok($$ insert into checklists (kind, name, destination) values ('template', 'X', 'Lake') $$, '23514', null,
                 'a template has no trip details');
select throws_ok($$ insert into checklists (kind, name) values ('trip', 'X') $$, '23514', null, 'only two kinds');
select throws_ok($$ update checklists set kind = 'active' where id = pg_temp.v('tpl') $$, '42501', null,
                 'a template stays a template');
select throws_ok($$ update checklists set owner_id = 'e2222222-2222-2222-2222-222222222222' where id = pg_temp.v('tpl') $$,
                 '42501', null, 'the owner cannot change');
select throws_ok($$ insert into checklist_items (checklist_id, label) values (pg_temp.v('tpl'), '  ') $$, '23514', null,
                 'an item needs a label');
select throws_ok($$ insert into checklist_categories (checklist_id, name) values (pg_temp.v('tpl'), repeat('x', 81)) $$,
                 '23514', null, 'category names are limited to 80 characters');

-- Checked dates follow the checkbox
update checklist_items set checked = true where id = pg_temp.v('gloves');
select isnt((select checked_at from checklist_items where id = pg_temp.v('gloves')), null, 'checking records when');
update checklist_items set checked = false where id = pg_temp.v('gloves');
select is((select checked_at from checklist_items where id = pg_temp.v('gloves')), null, 'unchecking clears it');
update checklist_items set checked_at = now() - interval '1 day' where id = pg_temp.v('helmet');
select is((select checked_at from checklist_items where id = pg_temp.v('helmet')), null,
          'checked_at cannot be set on an unchecked item');

-- Version conflicts only when the app sends a version
update checklist_items set label = 'Helmet + goggles' where id = pg_temp.v('helmet');
select is((select version from checklist_items where id = pg_temp.v('helmet')), 2, 'an edit bumps the version');
select throws_ok($$ update checklist_items set label = 'Old', version = 1 where id = pg_temp.v('helmet') $$, 'PT409', null,
                 'a stale version is refused');

-- ---------------------------------------------------------------------------
-- Another user sees and changes nothing
-- ---------------------------------------------------------------------------
select pg_temp.as_user('e2222222-2222-2222-2222-222222222222');
select is((select count(*)::int from checklists), 0, 'another user sees no checklists');
select is((select count(*)::int from checklist_items), 0, 'another user sees no items');
select is((select count(*)::int from checklist_categories), 0, 'another user sees no categories');
select throws_ok($$ insert into checklist_items (checklist_id, label) values (pg_temp.v('tpl'), 'Sneaky') $$, '23503', null,
                 'another user cannot add to the checklist');
select throws_ok($$ insert into checklist_categories (checklist_id, name) values (pg_temp.v('tpl'), 'Sneaky') $$, '23503', null,
                 'another user cannot add a category');
update checklist_items set checked = true where checklist_id = pg_temp.v('tpl');
select is(delete_checklist(pg_temp.v('tpl')), false, 'another user cannot delete the checklist');
select is(delete_checklist_item(pg_temp.v('helmet')), false, 'or one of its items');
select is(delete_checklist_category(pg_temp.v('gear'), true), false, 'or a category');
select throws_ok($$ select copy_checklist(pg_temp.v('tpl'), gen_random_uuid(), 'active') $$, 'P0002', null,
                 'another user cannot copy it');
select throws_ok($$ select set_checklist_order(pg_temp.v('tpl'), array[pg_temp.v('tools')], null) $$, 'P0002', null,
                 'another user cannot reorder it');
-- A direct API request cannot point a checklist at someone else's template,
-- and the answer is the same as for a template that does not exist.
select throws_ok($$ insert into checklists (kind, source_template_id) values ('active', pg_temp.v('tpl')) $$,
                 '23503', 'Template not found.', 'another user cannot start a checklist "from" the owner''s template');
select throws_ok($$ insert into checklists (kind, source_template_id) values ('active', gen_random_uuid()) $$,
                 '23503', 'Template not found.', 'a template that does not exist gets the same answer');
insert into checklists (id, kind) values ('e2222222-0000-0000-0000-000000000001', 'active');
select throws_ok($$ update checklists set source_template_id = pg_temp.v('tpl') where id = 'e2222222-0000-0000-0000-000000000001' $$,
                 '23503', 'Template not found.', 'or point an existing checklist at it');

select pg_temp.as_user('e1111111-1111-1111-1111-111111111122');
select is((select count(*)::int from checklist_items where checklist_id = pg_temp.v('tpl')), 4, 'the other user''s deletes changed nothing');
select is((select count(*)::int from checklist_items where checklist_id = pg_temp.v('tpl') and checked), 0,
          'the other user''s update changed nothing');
select is((select count(*)::int from checklists where source_template_id = pg_temp.v('tpl')), 0,
          'nothing points at the owner''s template');

-- ---------------------------------------------------------------------------
-- Start an active checklist from the template
-- ---------------------------------------------------------------------------
insert into t values ('trip', (select gen_random_uuid()::text));
select is(copy_checklist(pg_temp.v('tpl'), pg_temp.v('trip'), 'active', ' Tug Hill ', 'Tug Hill, NY', date '2027-01-15'),
          pg_temp.v('trip'), 'start a checklist from a template');
select results_eq($$ select kind, name, destination, departs_on, source_template_id from checklists where id = pg_temp.v('trip') $$,
                  $$ values ('active'::text, 'Tug Hill'::text, 'Tug Hill, NY'::text, date '2027-01-15', pg_temp.v('tpl')) $$,
                  'with the trip details and the template it came from');
select throws_ok($$ insert into checklists (kind, source_template_id) values ('active', pg_temp.v('trip')) $$,
                 '23503', 'Template not found.', 'a checklist can only be "from" a template, not another active checklist');
select is(pg_temp.contents(pg_temp.v('trip')), pg_temp.contents(pg_temp.v('tpl')),
          'categories, items, notes and order are copied, all unchecked');
select is((select count(*)::int from checklist_items i join checklist_items s on s.id = i.id
           where i.checklist_id = pg_temp.v('trip') and s.checklist_id = pg_temp.v('tpl')), 0, 'the copies are new rows');
select is((select count(*)::int from checklist_items i join checklist_categories k on k.id = i.category_id
           where i.checklist_id = pg_temp.v('trip') and k.checklist_id <> pg_temp.v('trip')), 0,
          'copied items point at the copied categories');
select is(copy_checklist(pg_temp.v('tpl'), pg_temp.v('trip'), 'active', 'Again'), pg_temp.v('trip'),
          'a retried copy returns the same checklist');
select is((select count(*)::int from checklist_items where checklist_id = pg_temp.v('trip')), 4, 'and copies nothing twice');

insert into t values ('scratch', (select gen_random_uuid()::text));
insert into checklists (id, kind) values (pg_temp.v('scratch'), 'active');
select is((select name from checklists where id = pg_temp.v('scratch')), null, 'an active checklist can start empty, without a name');

insert into t values ('dup0', (select gen_random_uuid()::text));
select copy_checklist(pg_temp.v('tpl'), pg_temp.v('dup0'), 'template', 'Scratch copy');

-- Changing the active checklist never changes the template
update checklist_items set checked = true where checklist_id = pg_temp.v('trip');
update checklist_items set label = 'Changed', notes = 'Trip note' where checklist_id = pg_temp.v('trip') and label = 'Gloves';
select ok(delete_checklist_item((select id from checklist_items where checklist_id = pg_temp.v('trip') and label = 'Phone charger')), 'delete an item');
insert into checklist_items (checklist_id, label) values (pg_temp.v('trip'), 'Snacks');
update checklist_categories set name = 'Riding gear' where checklist_id = pg_temp.v('trip') and name = 'Gear';
select is(pg_temp.contents(pg_temp.v('tpl')),
          '-/Phone charger//false, Gear/Helmet + goggles/Check the visor/false, Gear/Gloves//false, Tools/Spare plugs//false',
          'the template is unchanged by edits to the active checklist');

-- Reset
update checklist_items set checked = false where checklist_id = pg_temp.v('trip') and checked;
select is((select count(*)::int from checklist_items where checklist_id = pg_temp.v('trip') and checked), 0, 'reset unchecks every box');

-- Order
select set_checklist_order(pg_temp.v('trip'),
  array(select id from checklist_categories where checklist_id = pg_temp.v('trip') order by position desc),
  array(select id from checklist_items where checklist_id = pg_temp.v('trip') order by position desc) || pg_temp.v('helmet'));
select results_eq($$ select name from checklist_categories where checklist_id = pg_temp.v('trip') order by position $$,
                  $$ values ('Tools'::text), ('Riding gear'::text) $$, 'categories reordered');
select results_eq($$ select label from checklist_items where checklist_id = pg_temp.v('trip') order by position $$,
                  $$ values ('Snacks'::text), ('Spare plugs'::text), ('Changed'::text), ('Helmet + goggles'::text) $$,
                  'items reordered');
select is((select position from checklist_items where id = pg_temp.v('helmet')), 0,
          'ids from another checklist are ignored when reordering');

-- A category from another checklist is refused; deleting a category keeps its items
select throws_ok($$ update checklist_items set category_id = pg_temp.v('tools') where checklist_id = pg_temp.v('trip') and label = 'Snacks' $$,
                 '23503', null, 'an item can only use a category of its own checklist');
select throws_ok($$ update checklist_items set checklist_id = pg_temp.v('scratch') where checklist_id = pg_temp.v('trip') and label = 'Snacks' $$,
                 '42501', null, 'an item cannot move to another checklist');
select ok(delete_checklist_category((select id from checklist_categories where checklist_id = pg_temp.v('trip') and name = 'Tools')), 'delete a category');
select is((select category_id from checklist_items where checklist_id = pg_temp.v('trip') and label = 'Spare plugs'), null,
          'deleting a category keeps its items, without a category');

select ok(delete_checklist_category((select id from checklist_categories where checklist_id = pg_temp.v('dup0') and name = 'Gear'), true),
          'delete a category with its items');
select is(pg_temp.contents(pg_temp.v('dup0')), '-/Phone charger//false, Tools/Spare plugs//false', 'its items are gone, the rest stay');
select throws_ok($$ delete from checklist_items $$, '42501', null, 'no direct deletes');

-- ---------------------------------------------------------------------------
-- Save the active checklist as a template, and duplicate a template
-- ---------------------------------------------------------------------------
update checklist_items set checked = true where checklist_id = pg_temp.v('trip') and label = 'Snacks';
insert into t values ('tpl2', (select gen_random_uuid()::text));
select is(copy_checklist(pg_temp.v('trip'), pg_temp.v('tpl2'), 'template', 'Tug Hill trip'), pg_temp.v('tpl2'),
          'save an active checklist as a template');
select results_eq($$ select kind, name, destination, departs_on, source_template_id from checklists where id = pg_temp.v('tpl2') $$,
                  $$ values ('template'::text, 'Tug Hill trip'::text, null::text, null::date, null::uuid) $$,
                  'the new template has a name and no trip details');
select is(pg_temp.contents(pg_temp.v('tpl2')), replace(pg_temp.contents(pg_temp.v('trip')), 'Snacks//true', 'Snacks//false'),
          'with the same items, unchecked');
insert into t values ('dup', (select gen_random_uuid()::text));
select copy_checklist(pg_temp.v('tpl'), pg_temp.v('dup'), 'template', '  ');
select is((select name from checklists where id = pg_temp.v('dup')), 'Weekend ride', 'a duplicate keeps the name unless a new one is given');
select is(pg_temp.contents(pg_temp.v('dup')), pg_temp.contents(pg_temp.v('tpl')), 'a duplicate has the same contents');
select throws_ok($$ select copy_checklist(pg_temp.v('tpl'), gen_random_uuid(), 'trip') $$, '22023', null, 'unknown kinds are refused');

-- ---------------------------------------------------------------------------
-- Deleting is permanent and never affects other checklists
-- ---------------------------------------------------------------------------
select ok(delete_checklist(pg_temp.v('trip')), 'remove an active checklist');
select is(delete_checklist(pg_temp.v('trip')), false, 'removing it again is harmless');
select is((select count(*)::int from checklist_items where checklist_id = pg_temp.v('trip')), 0,
          'removing an active checklist removes its items');
select is(pg_temp.contents(pg_temp.v('tpl')),
          '-/Phone charger//false, Gear/Helmet + goggles/Check the visor/false, Gear/Gloves//false, Tools/Spare plugs//false',
          'removing an active checklist keeps its template');
insert into t values ('trip2', (select gen_random_uuid()::text));
select copy_checklist(pg_temp.v('tpl'), pg_temp.v('trip2'), 'active');
select ok(delete_checklist(pg_temp.v('tpl')), 'delete a template');
select is((select source_template_id from checklists where id = pg_temp.v('trip2')), null,
          'deleting a template keeps checklists started from it');
select is((select count(*)::int from checklist_items where checklist_id = pg_temp.v('trip2')), 4, 'with all their items');

-- ---------------------------------------------------------------------------
-- Limits
-- ---------------------------------------------------------------------------
insert into checklist_items (checklist_id, label) select pg_temp.v('scratch'), 'Item ' || g from generate_series(1, 500) g;
select throws_ok($$ insert into checklist_items (checklist_id, label) values (pg_temp.v('scratch'), 'One more') $$, '54000', null,
                 'up to 500 items per checklist');
insert into checklist_categories (checklist_id, name) select pg_temp.v('scratch'), 'Category ' || g from generate_series(1, 50) g;
select throws_ok($$ insert into checklist_categories (checklist_id, name) values (pg_temp.v('scratch'), 'One more') $$, '54000', null,
                 'up to 50 categories per checklist');
insert into checklists (kind) select 'active' from generate_series(1, 200 - (select count(*)::int from checklists));
select throws_ok($$ insert into checklists (kind) values ('active') $$, '54000', null, 'up to 200 checklists per owner');

select * from finish();
rollback;
