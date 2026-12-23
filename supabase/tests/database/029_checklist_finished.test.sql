-- Tests for migration 20261228090000_checklist_finished: finishing and
-- reopening an active checklist, templates never finished, copies always
-- active, owner-only, and the template untouched.
-- Everything runs in one transaction that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

insert into auth.users (id, email, email_confirmed_at) values
  ('f1111111-1111-1111-1111-111111111123', 'cf-owner@example.com', now()),
  ('f2222222-2222-2222-2222-222222222223', 'cf-other@example.com', now());

create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated, anon;

-- Structure
select has_column('public', 'checklists', 'finished_at', 'checklists.finished_at exists');
select col_type_is('public', 'checklists', 'finished_at', 'timestamp with time zone', 'finished_at is a timestamp');
select col_is_null('public', 'checklists', 'finished_at', 'finished_at is optional (null = active)');
select col_hasnt_default('public', 'checklists', 'finished_at', 'new checklists start active');

set local role authenticated;
select pg_temp.as_user('f1111111-1111-1111-1111-111111111123');
insert into checklists (id, kind, name) values ('c1111111-0000-0000-0000-000000000023', 'template', 'Weekend');
insert into checklist_items (checklist_id, label) values ('c1111111-0000-0000-0000-000000000023', 'Helmet');
select copy_checklist('c1111111-0000-0000-0000-000000000023', 'c2222222-0000-0000-0000-000000000023', 'active', 'Tug Hill');
update checklist_items set checked = true where checklist_id = 'c2222222-0000-0000-0000-000000000023';

-- Finish and reopen
select is((select finished_at from checklists where id = 'c2222222-0000-0000-0000-000000000023'), null, 'a new checklist is active');
update checklists set finished_at = now() where id = 'c2222222-0000-0000-0000-000000000023';
select isnt((select finished_at from checklists where id = 'c2222222-0000-0000-0000-000000000023'), null, 'the owner can finish it');
select is((select version from checklists where id = 'c2222222-0000-0000-0000-000000000023'), 2,
          'finishing is a normal saved change (version stamped, so other devices pick it up)');
select is((select finished_at from checklists where id = 'c1111111-0000-0000-0000-000000000023'), null,
          'finishing never touches the template');
select throws_ok($$ update checklists set finished_at = now() where id = 'c1111111-0000-0000-0000-000000000023' $$, '23514', null,
                 'a template cannot be finished');
select throws_ok($$ insert into checklists (kind, name, finished_at) values ('template', 'Done', now()) $$, '23514', null,
                 'or created finished');

-- Copies start active
select copy_checklist('c2222222-0000-0000-0000-000000000023', 'c3333333-0000-0000-0000-000000000023', 'template', 'From the trip');
select is((select finished_at from checklists where id = 'c3333333-0000-0000-0000-000000000023'), null,
          'saving a finished checklist as a template gives an unfinished template');
select copy_checklist('c1111111-0000-0000-0000-000000000023', 'c4444444-0000-0000-0000-000000000023', 'active');
select is((select finished_at from checklists where id = 'c4444444-0000-0000-0000-000000000023'), null,
          'a checklist started from the template is active');

-- Another user cannot see or change it
select pg_temp.as_user('f2222222-2222-2222-2222-222222222223');
update checklists set finished_at = null where id = 'c2222222-0000-0000-0000-000000000023';
select pg_temp.as_user('f1111111-1111-1111-1111-111111111123');
select isnt((select finished_at from checklists where id = 'c2222222-0000-0000-0000-000000000023'), null,
            'another user cannot reopen it');
reset role;
set local role anon;
select throws_ok($$ update checklists set finished_at = null $$, '42501', null, 'anonymous users cannot change it');
reset role;
set local role authenticated;
select pg_temp.as_user('f1111111-1111-1111-1111-111111111123');

-- Reopen; reset as the app does it (reopen, then untick)
update checklists set finished_at = null where id = 'c2222222-0000-0000-0000-000000000023';
select is((select finished_at from checklists where id = 'c2222222-0000-0000-0000-000000000023'), null, 'the owner can reopen it');
update checklists set finished_at = now() where id = 'c2222222-0000-0000-0000-000000000023';
update checklists set finished_at = null where id = 'c2222222-0000-0000-0000-000000000023';
update checklist_items set checked = false where checklist_id = 'c2222222-0000-0000-0000-000000000023';
select is((select count(*)::int from checklist_items i join checklists c on c.id = i.checklist_id
           where c.id = 'c2222222-0000-0000-0000-000000000023' and (i.checked or c.finished_at is not null)), 0,
          'reset leaves it active with every box unticked');

select * from finish();
rollback;
