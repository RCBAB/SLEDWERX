-- Tests for migration 20261204090000_sharing (Migration 19: garage sharing,
-- effective roles, invitations, the sharing switch).
-- Run with: npx supabase test db   (requires the local Supabase stack)
--
-- Everything runs in one transaction that is rolled back.
-- Identity is simulated the way PostgREST does it: role + JWT claims.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(187);

-- ---------------------------------------------------------------------------
-- Identities
-- ---------------------------------------------------------------------------
-- O owner; E, M, V garage editor, mechanic, viewer; S individual snowmobile
-- share only; X garage viewer + snowmobile editor; Y garage editor +
-- snowmobile viewer; U unrelated; N unconfirmed email; Z invited later.
\set as_O 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-000000000001","role":"authenticated"}'';'
\set as_E 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-000000000002","role":"authenticated"}'';'
\set as_M 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-000000000003","role":"authenticated"}'';'
\set as_V 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-000000000004","role":"authenticated"}'';'
\set as_S 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-000000000005","role":"authenticated"}'';'
\set as_X 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-000000000006","role":"authenticated"}'';'
\set as_Y 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-000000000007","role":"authenticated"}'';'
\set as_U 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-000000000008","role":"authenticated"}'';'
\set as_N 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-000000000009","role":"authenticated"}'';'
\set as_Z 'set local role authenticated; set local request.jwt.claims = ''{"sub":"19000000-0000-0000-0000-00000000000a","role":"authenticated"}'';'
\set as_admin 'reset role; set local request.jwt.claims = ''{}'';'

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('19000000-0000-0000-0000-000000000001', 'owner19@example.com',    now(), '{"display_name":"Olive Owner"}'),
  ('19000000-0000-0000-0000-000000000002', 'editor19@example.com',   now(), '{"display_name":"Eddie Editor"}'),
  ('19000000-0000-0000-0000-000000000003', 'mechanic19@example.com', now(), '{"display_name":"Mia Mechanic"}'),
  ('19000000-0000-0000-0000-000000000004', 'viewer19@example.com',   now(), '{"display_name":"Val Viewer"}'),
  ('19000000-0000-0000-0000-000000000005', 'single19@example.com',   now(), '{"display_name":"Sam Single"}'),
  ('19000000-0000-0000-0000-000000000006', 'xboth19@example.com',    now(), '{"display_name":"Xan Both"}'),
  ('19000000-0000-0000-0000-000000000007', 'yboth19@example.com',    now(), '{"display_name":"Yas Both"}'),
  ('19000000-0000-0000-0000-000000000008', 'unrelated19@example.com', now(), '{"display_name":"Uma Unrelated"}'),
  ('19000000-0000-0000-0000-000000000009', 'unconfirmed19@example.com', null, '{"display_name":"Ned Unconfirmed"}'),
  ('19000000-0000-0000-0000-00000000000a', 'zed19@example.com',      now(), '{"display_name":"Zed Later"}');

create temporary table t (k text primary key, v text) on commit drop;
grant select, insert, update, delete on t to authenticated;

insert into t values
  ('GA', (select id::text from public.garages where owner_id = '19000000-0000-0000-0000-000000000001' and is_default)),
  ('S1', '19a00000-0000-0000-0000-000000000001'),
  ('S2', '19a00000-0000-0000-0000-000000000002'),
  ('S3', '19a00000-0000-0000-0000-000000000003');

-- Rows of a snowmobile the current user can read, across every table and view
-- with a sled_id (RLS applies: this runs as the caller).
create function pg_temp.visible_rows(p_sled uuid) returns bigint language plpgsql as $$
declare v_t text; v_n bigint; v_total bigint := 0;
begin
  for v_t in
    select c.table_name from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'sled_id'
      and c.table_name not in ('sled_shares', 'sled_invitations')
  loop
    execute format('select count(*) from public.%I where sled_id = $1', v_t) using p_sled into v_n;
    v_total := v_total + v_n;
  end loop;
  return v_total + (select count(*) from public.sleds where id = p_sled);
end;
$$;
-- Every permission of the matrix, as one comparable text.
create function pg_temp.perms(p_sled uuid) returns text language sql as $$
  select coalesce(private.sled_role(p_sled), 'none') || ':' || string_agg(
    case when private.has_sled_permission(p_sled, p) then p else '-' end, ',' order by o)
  from unnest(array['view', 'edit_sled', 'add_records', 'edit_records', 'soft_delete_records',
                    'restore_records', 'manage_sled']) with ordinality as x(p, o);
$$;
grant execute on function pg_temp.visible_rows(uuid), pg_temp.perms(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Structure
-- ---------------------------------------------------------------------------
select has_table('public', 'garage_members', 'garage_members exists');
select has_table('public', 'garage_invitations', 'garage_invitations exists');
select has_table('private', 'sharing_settings', 'sharing_settings exists');
select is((select count(*)::int from private.sharing_settings), 1, 'the sharing switch has exactly one row');
select ok((select relrowsecurity from pg_class where oid = 'public.garage_members'::regclass)
      and (select relrowsecurity from pg_class where oid = 'public.garage_invitations'::regclass)
      and (select relrowsecurity from pg_class where oid = 'private.sharing_settings'::regclass),
  'RLS is on for the new tables');
select is_empty($$ select privilege_type from information_schema.role_table_grants
  where grantee in ('authenticated', 'anon') and table_name in ('garage_members', 'garage_invitations')
    and privilege_type <> 'SELECT' $$,
  'signed-in users cannot write garage members or invitations directly');
select is_empty($$ select privilege_type from information_schema.role_table_grants
  where grantee = 'anon' and table_name in ('garage_members', 'garage_invitations') $$,
  'visitors have no access to garage members or invitations');
select ok(not has_table_privilege('authenticated', 'private.sharing_settings', 'select, insert, update, delete')
      and not has_table_privilege('anon', 'private.sharing_settings', 'select, insert, update, delete'),
  'nobody but the database owner can read or change the sharing switch');
select ok(not has_function_privilege('authenticated', 'private.user_sled_share_role(uuid, uuid)', 'execute'),
  'users cannot look up other people''s roles');
select is_empty($$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute') $$,
  'visitors cannot execute any SledWerx function (including the new ones)');
select is(private.cleanup_registry_problems(), '{}'::text[], 'the cleanup registry has no problems');
select is((select string_agg(table_name || '=' || expiry, ',' order by sort_order) from private.cleanup_record_tables
           where table_name like 'garage\_%'),
  'garage_invitations=invitation,garage_members=share', 'the new tables are registered for cleanup like their snowmobile counterparts');
select is((select deletion_enabled::text || ',' || retention_enabled::text from private.cleanup_settings),
  'false,false', 'cleanup deletion and retention stay off');
select is_empty($$ select a.attname from pg_attribute a
  where a.attrelid in ('public.garage_members'::regclass, 'public.garage_invitations'::regclass)
    and a.attname like '%token%' and a.attname <> 'token_hash' $$,
  'only a token hash is stored, never a token');
select is_empty($$ select p.proname from pg_proc p
  where p.proname in ('preview_invitation', 'sled_contributors', 'my_sled_roles')
    and 'email' = any(p.proargnames) $$,
  'the functions open to members never return an email');

-- The switch defaults to off: a fresh migration row is false (the local seed
-- turned it on for development).
select is((select column_default from information_schema.columns
           where table_schema = 'private' and table_name = 'sharing_settings' and column_name = 'invitations_enabled'),
  'false', 'invitations are off by default (production stays off until activation)');

-- ---------------------------------------------------------------------------
-- Fixtures: the owner's garages and snowmobiles
-- ---------------------------------------------------------------------------
:as_O
insert into public.garages (id, name) values ('19b00000-0000-0000-0000-00000000000b', 'Cabin');
insert into t values ('GB', '19b00000-0000-0000-0000-00000000000b');
insert into public.sleds (id, garage_id, model_year, make, model, nickname) values
  ('19a00000-0000-0000-0000-000000000001', (select v::uuid from t where k = 'GA'), 2024, 'Polaris', 'RMK', 'Blue'),
  ('19a00000-0000-0000-0000-000000000002', (select v::uuid from t where k = 'GA'), 2022, 'Ski-Doo', 'Summit', null),
  ('19a00000-0000-0000-0000-000000000003', '19b00000-0000-0000-0000-00000000000b', 2020, 'Arctic Cat', 'M8000', null);
insert into public.sled_readings (sled_id, read_on, odometer_mi)
  select id, current_date - 1, 100 from public.sleds where id::text like '19a00000%';

-- ---------------------------------------------------------------------------
-- Garage invitations (switch on)
-- ---------------------------------------------------------------------------
insert into t select 'tokE', token from public.create_garage_invitation((select v::uuid from t where k = 'GA'), ' Editor19@Example.COM ', 'editor');
insert into t select 'tokM', token from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'mechanic19@example.com', 'mechanic');
insert into t select 'tokV', token from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'viewer19@example.com', 'viewer');
insert into t select 'tokX', token from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'xboth19@example.com', 'viewer');
insert into t select 'tokY', token from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'yboth19@example.com', 'editor');
insert into t select 'tokN', token from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'unconfirmed19@example.com', 'viewer');
insert into t select 'tokS1', token from public.create_sled_invitation('19a00000-0000-0000-0000-000000000001', 'single19@example.com', 'viewer');
insert into t select 'tokX1', token from public.create_sled_invitation('19a00000-0000-0000-0000-000000000001', 'xboth19@example.com', 'editor');
insert into t select 'tokY1', token from public.create_sled_invitation('19a00000-0000-0000-0000-000000000001', 'yboth19@example.com', 'viewer');

select is((select email from public.garage_invitations where role = 'editor' and email like 'editor%'),
  'editor19@example.com', 'garage invitation emails are trimmed and lower-cased');
select ok((select bool_and(expires_at between now() + interval '30 days' - interval '1 minute' and now() + interval '30 days')
           from public.garage_invitations),
  'garage invitations expire after 30 days');
select ok((select bool_and(expires_at between now() + interval '30 days' - interval '1 minute' and now() + interval '30 days')
           from public.sled_invitations),
  'snowmobile invitations now expire after 30 days');
select throws_ok($$ select * from public.create_sled_invitation('19a00000-0000-0000-0000-000000000002', 'zed19@example.com', 'viewer', 7) $$,
  '22023', 'Invitations expire after 30 days.', 'a snowmobile invitation cannot be shorter than 30 days');
select throws_ok($$ select * from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'owner19@example.com', 'editor') $$,
  '22023', 'You already own this garage.', 'the owner cannot invite themselves');
select throws_ok($$ select * from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'not-an-email', 'editor') $$,
  '23514', null, 'an invalid email is rejected');
select throws_ok($$ select * from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'zed19@example.com', null) $$,
  '22023', 'A role is required.', 'a role is required');
select is((select count(*)::int from public.garage_invitations), 6, 'the owner sees their garage invitations');
select is((select count(*)::int from public.audit_log where table_name = 'garage_invitations' and new_data ? 'token_hash'), 0,
  'invitation token hashes are never written to the audit log');
select is((select count(*)::int from public.audit_log where table_name = 'garage_invitations'
           and garage_id = (select v::uuid from t where k = 'GA') and category = 'sharing' and sled_id is null), 6,
  'garage invitations are audited under their garage, as sharing history');

-- Re-inviting replaces the pending invitation (the old link stops working).
insert into t select 'tokV_old', v from t where k = 'tokV';
update t set v = (select token from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'viewer19@example.com', 'viewer')) where k = 'tokV';
select is((select count(*)::int from public.garage_invitations where email = 'viewer19@example.com' and revoked_at is null), 1,
  're-inviting replaces the earlier pending invitation');

-- Non-owners cannot invite, see invitations or manage anything.
:as_U
select throws_ok($$ select * from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'zed19@example.com', 'viewer') $$,
  '42501', 'Only the owner can share this garage.', 'an unrelated user cannot share someone else''s garage');
select is_empty($$ select 1 from public.garage_invitations $$, 'an unrelated user sees no garage invitations');
select is_empty($$ select 1 from public.garages where owner_id = '19000000-0000-0000-0000-000000000001' $$,
  'an unrelated user cannot see the owner''s garages');
select is(public.sharing_invitations_enabled(), true, 'the screens can tell that invitations are on (local)');

-- ---------------------------------------------------------------------------
-- Preview and acceptance
-- ---------------------------------------------------------------------------
:as_E
select is((select kind || '|' || role || '|' || matches_account || '|' || target_name || '|' || owner_name
           from public.preview_invitation((select v from t where k = 'tokE'))),
  'garage|editor|true|My Garage|Olive Owner', 'the invited person can preview their invitation (names, no email)');
select is((select count(*)::int from public.preview_invitation((select v from t where k = 'tokM'))
           where target_name is null and owner_name is null and not matches_account), 1,
  'previewing someone else''s invitation shows no names');
select is_empty($$ select * from public.preview_invitation('guess') $$, 'a made-up token previews nothing');
select throws_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokM')) $$,
  '42501', 'This invitation is invalid or has expired.', 'an invitation only works for the invited email');
select throws_ok($$ select public.accept_garage_invitation('guess') $$,
  '42501', 'This invitation is invalid or has expired.', 'a made-up garage token does not work');
select throws_ok($$ select public.accept_sled_invitation((select v from t where k = 'tokE')) $$,
  '42501', 'This invitation is invalid or has expired.', 'a garage token is not a snowmobile token');
select is(public.accept_garage_invitation((select v from t where k = 'tokE')), (select v::uuid from t where k = 'GA'),
  'the invited editor accepts (email matched regardless of letter case)');
select throws_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokE')) $$,
  '42501', 'This invitation is invalid or has expired.', 'a garage invitation cannot be used twice');
select is_empty($$ select * from public.preview_invitation((select v from t where k = 'tokE')) $$,
  'a used invitation previews nothing');

:as_M
select lives_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokM')) $$, 'the mechanic accepts');
:as_V
select throws_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokV_old')) $$,
  '42501', 'This invitation is invalid or has expired.', 'a replaced garage invitation no longer works');
select lives_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokV')) $$, 'the viewer accepts');
:as_X
select lives_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokX')) $$, 'X accepts garage viewer');
select lives_ok($$ select public.accept_sled_invitation((select v from t where k = 'tokX1')) $$,
  'X, a garage member, also accepts snowmobile editor');
:as_Y
select lives_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokY')) $$, 'Y accepts garage editor');
select lives_ok($$ select public.accept_sled_invitation((select v from t where k = 'tokY1')) $$, 'Y also accepts snowmobile viewer');
:as_S
select lives_ok($$ select public.accept_sled_invitation((select v from t where k = 'tokS1')) $$, 'S accepts snowmobile viewer');
:as_N
select throws_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokN')) $$,
  '42501', 'This invitation is invalid or has expired.', 'an unconfirmed email cannot accept a garage invitation');
select is((select email_confirmed from public.preview_invitation((select v from t where k = 'tokN'))), false,
  'the preview tells an unconfirmed account to confirm its email');

-- Expired invitations (moved into the past by the database owner only).
:as_admin
set local session_replication_role = replica;
update public.garage_invitations set expires_at = now() - interval '1 second' where email = 'unconfirmed19@example.com' and revoked_at is null;
set local session_replication_role = origin;
update auth.users set email_confirmed_at = now() where id = '19000000-0000-0000-0000-000000000009';
:as_N
select throws_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokN')) $$,
  '42501', 'This invitation is invalid or has expired.', 'an expired garage invitation cannot be accepted');
select is_empty($$ select * from public.preview_invitation((select v from t where k = 'tokN')) $$,
  'an expired invitation previews nothing');

-- ---------------------------------------------------------------------------
-- Resend / copy a new link (reissue)
-- ---------------------------------------------------------------------------
:as_O
select is((select status from public.garage_sharing_overview((select v::uuid from t where k = 'GA'))
           where entry_kind = 'invitation' and email = 'unconfirmed19@example.com'),
  'expired', 'the owner sees the invitation as expired');
insert into t select 'tokN2', token from public.reissue_garage_invitation(
  (select id from public.garage_invitations where email = 'unconfirmed19@example.com' and revoked_at is null and accepted_at is null));
select is((select count(*)::int from public.garage_invitations
           where email = 'unconfirmed19@example.com' and revoked_at is null and accepted_at is null
             and expires_at > now() + interval '29 days'), 1,
  'reissuing creates one new invitation with a fresh 30 days');
select is((select count(*)::int from public.garage_invitations where email = 'unconfirmed19@example.com' and revoked_at is not null), 1,
  'reissuing cancels the previous invitation');
insert into t select 'tokZ', token from public.create_sled_invitation('19a00000-0000-0000-0000-000000000002', 'zed19@example.com', 'mechanic');
insert into t select 'tokZ2', token from public.reissue_sled_invitation(
  (select id from public.sled_invitations where email = 'zed19@example.com' and revoked_at is null));
select is((select role::text from public.sled_invitations where email = 'zed19@example.com' and revoked_at is null), 'mechanic',
  'a reissued snowmobile invitation keeps its email and role');
:as_N
select throws_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokN')) $$,
  '42501', 'This invitation is invalid or has expired.', 'the previous link no longer works after a new link is generated');
select lives_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokN2')) $$, 'the new link works');
:as_Z
select throws_ok($$ select public.accept_sled_invitation((select v from t where k = 'tokZ')) $$,
  '42501', 'This invitation is invalid or has expired.', 'a resent snowmobile invitation invalidates the earlier link');
:as_E
select throws_ok($$ select * from public.reissue_garage_invitation((select id from public.garage_invitations limit 1)) $$,
  'P0002', null, 'a member cannot resend garage invitations');
select throws_ok($$ select * from public.reissue_sled_invitation((select id from public.sled_invitations limit 1)) $$,
  'P0002', null, 'a member cannot resend snowmobile invitations');

-- Email delivery bookkeeping.
:as_O
select lives_ok($$ select public.record_invitation_email(
  (select id from public.sled_invitations where email = 'zed19@example.com' and revoked_at is null), true) $$,
  'the owner records a sent email');
select ok((select email_sent_at is not null and email_failed_at is null from public.sled_invitations
           where email = 'zed19@example.com' and revoked_at is null), 'the sent time is stored');
select lives_ok($$ select public.record_invitation_email(
  (select id from public.sled_invitations where email = 'zed19@example.com' and revoked_at is null), false) $$,
  'the owner records a failed email');
select ok((select email_failed_at is not null from public.sled_invitations
           where email = 'zed19@example.com' and revoked_at is null), 'the failure is stored for the resend prompt');
:as_E
select throws_ok($$ select public.record_invitation_email(
  (select id from public.sled_invitations where email = 'zed19@example.com' and revoked_at is null), true) $$,
  'P0002', null, 'only the owner records email delivery');

-- ---------------------------------------------------------------------------
-- The permission matrix (effective roles)
-- ---------------------------------------------------------------------------
:as_O
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000001'),
  'owner:view,edit_sled,add_records,edit_records,soft_delete_records,restore_records,manage_sled', 'owner: everything');
:as_E
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000001'),
  'editor:view,edit_sled,add_records,edit_records,soft_delete_records,restore_records,-', 'garage editor: everything but managing the snowmobile');
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000002'),
  'editor:view,edit_sled,add_records,edit_records,soft_delete_records,restore_records,-', 'garage editor: every snowmobile in the garage');
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000003'), 'none:-,-,-,-,-,-,-', 'garage editor: nothing in another garage');
:as_M
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000001'),
  'mechanic:view,-,add_records,-,-,-,-', 'garage mechanic: view and add records');
:as_V
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000001'), 'viewer:view,-,-,-,-,-,-', 'garage viewer: view only');
:as_S
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000001'), 'viewer:view,-,-,-,-,-,-', 'snowmobile viewer: view only');
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000002'), 'none:-,-,-,-,-,-,-', 'snowmobile share: no other snowmobile');
select is_empty($$ select 1 from public.garages where owner_id = '19000000-0000-0000-0000-000000000001' $$,
  'an individual share never shows the garage');
:as_X
select is(private.sled_role('19a00000-0000-0000-0000-000000000001'), 'editor',
  'garage viewer + snowmobile editor = editor on that snowmobile (the higher role)');
select is(private.sled_role('19a00000-0000-0000-0000-000000000002'), 'viewer',
  'garage viewer + snowmobile editor = viewer on the garage''s other snowmobiles');
select is((select array_agg(x order by x) from private.shared_sled_ids(array['editor']::public.sled_share_role[]) x),
  array['19a00000-0000-0000-0000-000000000001']::uuid[], 'editor-only checks see only the editor snowmobile');
select is((select array_agg(x order by x) from private.shared_sled_ids(array['viewer']::public.sled_share_role[]) x),
  array['19a00000-0000-0000-0000-000000000002']::uuid[], 'the lower role is never also granted (no viewer row for the editor snowmobile)');
:as_Y
select is(private.sled_role('19a00000-0000-0000-0000-000000000001'), 'editor',
  'garage editor + snowmobile viewer = editor (a lower share never lowers access)');
select is((select string_agg(sled_id::text || '=' || role, ',' order by sled_id) from public.my_sled_roles()),
  '19a00000-0000-0000-0000-000000000001=editor,19a00000-0000-0000-0000-000000000002=editor',
  'my_sled_roles gives one effective role per snowmobile');
:as_U
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000001'), 'none:-,-,-,-,-,-,-', 'unrelated user: nothing');
select is(pg_temp.visible_rows('19a00000-0000-0000-0000-000000000001'), 0::bigint, 'unrelated user reads no snowmobile data');
select is_empty($$ select * from public.my_sled_roles() $$, 'unrelated user has no roles');

-- Garage visibility and owner-only actions.
:as_V
select is((select array_agg(id) from public.garages where owner_id = '19000000-0000-0000-0000-000000000001'),
  array[(select v::uuid from t where k = 'GA')], 'a member sees the shared garage only, not the owner''s other garages');
select is((select count(*)::int from public.sleds where owner_id = '19000000-0000-0000-0000-000000000001'), 2,
  'a member sees every snowmobile in the shared garage');
select is(pg_temp.visible_rows('19a00000-0000-0000-0000-000000000001') > 1, true, 'a member reads the snowmobile''s data');
:as_E
update public.garages set name = 'Hacked' where id = (select v::uuid from t where k = 'GA');
select is((select name from public.garages where id = (select v::uuid from t where k = 'GA')), 'My Garage', 'a garage editor cannot rename the garage');
select throws_ok($$ insert into public.sleds (garage_id, model_year, make, model) values ((select v::uuid from t where k = 'GA'), 2025, 'Yamaha', 'Sidewinder') $$,
  '42501', 'Only the owner can add snowmobiles to this garage.', 'a garage editor cannot add a snowmobile');
select throws_ok($$ select public.create_sled('Yamaha', 'Sidewinder', 2025, 0, null, null, null, null, (select v::uuid from t where k = 'GA')) $$,
  '42501', 'Only the owner can add snowmobiles to this garage.', 'a garage editor cannot add a snowmobile through create_sled');
select throws_ok($$ update public.sleds set deleted_at = now() where id = '19a00000-0000-0000-0000-000000000002' $$,
  '42501', 'Only the owner can delete or restore a snowmobile.', 'a garage editor cannot delete a snowmobile');
select throws_ok($$ update public.sleds set garage_id = '19b00000-0000-0000-0000-00000000000b' where id = '19a00000-0000-0000-0000-000000000002' $$,
  '42501', 'Only the owner can move a snowmobile.', 'a garage editor cannot move (transfer) a snowmobile');
select throws_ok($$ select public.permanently_delete_sled('19a00000-0000-0000-0000-000000000002') $$,
  'P0002', null, 'a garage editor cannot permanently delete a snowmobile');
select lives_ok($$ update public.sleds set notes = 'Edited by the garage editor' where id = '19a00000-0000-0000-0000-000000000002' $$,
  'a garage editor can edit snowmobile details');
select is((select owner_id from public.sleds where id = '19a00000-0000-0000-0000-000000000002'),
  '19000000-0000-0000-0000-000000000001'::uuid, 'ownership never changes');
select throws_ok($$ select * from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'zed19@example.com', 'viewer') $$,
  '42501', 'Only the owner can share this garage.', 'a garage editor cannot invite people');
select throws_ok($$ select * from public.create_sled_invitation('19a00000-0000-0000-0000-000000000001', 'zed19@example.com', 'viewer') $$,
  '42501', null, 'a garage editor cannot share a snowmobile');
select is_empty($$ select 1 from public.garage_invitations $$, 'members cannot see garage invitations');
select is_empty($$ select 1 from public.sled_invitations $$, 'members cannot see snowmobile invitations');
select is((select count(*)::int from public.garage_members), 1, 'a member sees only their own membership');
select is_empty($$ select 1 from public.sled_shares $$, 'a member cannot see other people''s snowmobile shares');
select throws_ok($$ select public.update_garage_member_role(
  (select id from public.garage_members where user_id = '19000000-0000-0000-0000-000000000002'), 'editor') $$,
  'P0002', null, 'a member cannot change roles');
select throws_ok($$ select * from public.garage_sharing_overview((select v::uuid from t where k = 'GA')) $$,
  'P0002', null, 'a member cannot open the garage access list (it has emails)');
select throws_ok($$ select * from public.sled_sharing_overview('19a00000-0000-0000-0000-000000000001') $$,
  'P0002', null, 'a member cannot open the snowmobile access list (it has emails)');
select throws_ok($$ insert into public.garage_members (garage_id, user_id, role) values ((select v::uuid from t where k = 'GA'), '19000000-0000-0000-0000-000000000008', 'editor') $$,
  '42501', null, 'members cannot be added directly');
select throws_ok($$ select private.user_sled_share_role('19a00000-0000-0000-0000-000000000001', '19000000-0000-0000-0000-000000000004') $$,
  '42501', null, 'a member cannot look up another member''s role');

-- Mechanic: own records only.
:as_M
select lives_ok($$ insert into public.sled_readings (id, sled_id, read_on, odometer_mi)
  values ('19c00000-0000-0000-0000-000000000001', '19a00000-0000-0000-0000-000000000001', current_date, 150) $$,
  'a garage mechanic can add a record');
select ok(private.can_modify_sled_record('19a00000-0000-0000-0000-000000000001', '19000000-0000-0000-0000-000000000003')
      and not private.can_modify_sled_record('19a00000-0000-0000-0000-000000000001', '19000000-0000-0000-0000-000000000001'),
  'a garage mechanic can edit only their own records');

-- Audit visibility follows the effective role.
:as_E
select ok((select count(*) from public.audit_log where sled_id = '19a00000-0000-0000-0000-000000000001') > 0,
  'a garage editor reads the snowmobile''s history');
select is_empty($$ select 1 from public.audit_log where garage_id = (select v::uuid from t where k = 'GA') $$,
  'a garage editor cannot read garage or sharing history');
:as_V
select is_empty($$ select 1 from public.audit_log where sled_id in (select id from public.sleds where owner_id = '19000000-0000-0000-0000-000000000001')
  or garage_id = (select v::uuid from t where k = 'GA') $$, 'a garage viewer cannot read history');
:as_M
select is((select count(*)::int from public.audit_log where sled_id = '19a00000-0000-0000-0000-000000000001'
           and record_created_by <> '19000000-0000-0000-0000-000000000003'), 0,
  'a garage mechanic reads only the history of records they created');
select is((select count(*)::int from public.audit_log where record_id = '19c00000-0000-0000-0000-000000000001'), 1,
  'a garage mechanic reads the history of their own record');

-- ---------------------------------------------------------------------------
-- Profiles: display names only, never unrelated people
-- ---------------------------------------------------------------------------
:as_V
select is((select string_agg(display_name, ',' order by display_name) from public.profiles), 'Olive Owner,Val Viewer',
  'a member sees only their own and the owner''s name, not other members or unrelated users');
select is_empty($$ select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles'
  and column_name not in ('id', 'display_name', 'created_at', 'created_by', 'updated_at', 'updated_by', 'version') $$,
  'profiles hold no private information (no email)');
:as_U
select is((select string_agg(display_name, ',') from public.profiles), 'Uma Unrelated', 'an unrelated user sees only themselves');
:as_O
select is((select count(*)::int from public.profiles), 8,
  'the owner sees their members'' and shared users'' names (not unrelated users)');
select ok(not exists (select 1 from public.profiles where display_name in ('Uma Unrelated', 'Zed Later')),
  'the owner does not see people who never joined');

-- ---------------------------------------------------------------------------
-- Owner overviews: effective role and "other access"
-- ---------------------------------------------------------------------------
select is((select string_agg(display_name || '=' || role || '/' || coalesce(snowmobile_access_role::text, '-'), ',' order by display_name)
           from public.garage_sharing_overview((select v::uuid from t where k = 'GA')) where entry_kind = 'member'),
  'Eddie Editor=editor/-,Mia Mechanic=mechanic/-,Ned Unconfirmed=viewer/-,Val Viewer=viewer/-,Xan Both=viewer/editor,Yas Both=editor/viewer',
  'the garage list shows each member''s role and any snowmobile access they also hold');
select is((select email from public.garage_sharing_overview((select v::uuid from t where k = 'GA')) where display_name = 'Eddie Editor'),
  'editor19@example.com', 'the owner sees members'' emails');
select is((select string_agg(entry_kind || ':' || display_name || '=' || role || '/' || coalesce(other_access_role::text, '-') || '>' || effective_role,
                             ',' order by entry_kind, display_name)
           from public.sled_sharing_overview('19a00000-0000-0000-0000-000000000001') where entry_kind <> 'invitation'),
  'garage_member:Eddie Editor=editor/->editor,garage_member:Mia Mechanic=mechanic/->mechanic,garage_member:Ned Unconfirmed=viewer/->viewer,'
  || 'garage_member:Val Viewer=viewer/->viewer,garage_member:Xan Both=viewer/editor>editor,garage_member:Yas Both=editor/viewer>editor,'
  || 'share:Sam Single=viewer/->viewer,share:Xan Both=editor/viewer>editor,share:Yas Both=viewer/editor>editor',
  'the snowmobile list shows both kinds of access and the effective role');

-- ---------------------------------------------------------------------------
-- Removing one kind of access leaves the other
-- ---------------------------------------------------------------------------
select lives_ok($$ select public.revoke_garage_member(
  (select id from public.garage_members where user_id = '19000000-0000-0000-0000-000000000006' and revoked_at is null)) $$,
  'the owner removes X''s garage membership');
:as_X
select is(private.sled_role('19a00000-0000-0000-0000-000000000001'), 'editor', 'X keeps the individual snowmobile share');
select is(private.sled_role('19a00000-0000-0000-0000-000000000002'), null, 'X loses every other snowmobile in the garage at once');
select is(pg_temp.visible_rows('19a00000-0000-0000-0000-000000000002'), 0::bigint, 'X reads none of that snowmobile''s data');
select is_empty($$ select 1 from public.garages where owner_id = '19000000-0000-0000-0000-000000000001' $$, 'X no longer sees the garage');
select is((select count(*)::int from public.garage_members where revoked_at is not null), 1,
  'X can see the revoked membership, so devices clear cached data');
:as_O
select lives_ok($$ select public.revoke_sled_share(
  (select id from public.sled_shares where user_id = '19000000-0000-0000-0000-000000000006' and revoked_at is null)) $$,
  'the owner removes X''s snowmobile share too');
:as_X
select is(pg_temp.visible_rows('19a00000-0000-0000-0000-000000000001'), 0::bigint, 'with both removed X reads nothing');

-- Photos: new URLs cannot be obtained after access is revoked.
:as_admin
insert into storage.objects (bucket_id, name) values
  ('sled-photos', '19a00000-0000-0000-0000-000000000002/19d00000-0000-0000-0000-000000000001.jpg');
:as_V
select is((select count(*)::int from storage.objects where bucket_id = 'sled-photos'
           and name like '19a00000-0000-0000-0000-000000000002/%'), 1, 'a garage member can read the snowmobile''s photo');
:as_X
select is((select count(*)::int from storage.objects where bucket_id = 'sled-photos'
           and name like '19a00000-0000-0000-0000-000000000002/%'), 0,
  'a removed member cannot read the photo (so no new signed URL can be created)');

-- ---------------------------------------------------------------------------
-- Role changes
-- ---------------------------------------------------------------------------
:as_O
select lives_ok($$ select public.update_garage_member_role(
  (select id from public.garage_members where user_id = '19000000-0000-0000-0000-000000000002' and revoked_at is null), 'viewer') $$,
  'the owner lowers a member''s role');
:as_E
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000002'), 'viewer:view,-,-,-,-,-,-', 'the lower role applies immediately');
update public.sleds set notes = 'No longer allowed' where id = '19a00000-0000-0000-0000-000000000002';
select isnt((select notes from public.sleds where id = '19a00000-0000-0000-0000-000000000002'), 'No longer allowed',
  'a lowered member can no longer edit');

-- ---------------------------------------------------------------------------
-- Recently Deleted and restore
-- ---------------------------------------------------------------------------
:as_O
update public.sleds set deleted_at = now() where id = '19a00000-0000-0000-0000-000000000001';
select is(pg_temp.perms('19a00000-0000-0000-0000-000000000001'), 'owner:view,-,-,-,-,-,manage_sled',
  'the owner can still open a snowmobile in Recently Deleted');
:as_Y
select is(pg_temp.visible_rows('19a00000-0000-0000-0000-000000000001'), 0::bigint, 'a garage member cannot see a deleted snowmobile');
:as_S
select is(pg_temp.visible_rows('19a00000-0000-0000-0000-000000000001'), 0::bigint, 'a snowmobile share cannot see a deleted snowmobile');
:as_O
update public.sleds set deleted_at = null where id = '19a00000-0000-0000-0000-000000000001';
:as_Y
select is(private.sled_role('19a00000-0000-0000-0000-000000000001'), 'editor',
  'garage members regain access automatically when the snowmobile is restored');
:as_S
select is(private.sled_role('19a00000-0000-0000-0000-000000000001'), null,
  'an individual share stays suspended after the restore');
:as_O
select is((select status from public.sled_sharing_overview('19a00000-0000-0000-0000-000000000001') where display_name = 'Sam Single'),
  'suspended', 'the owner sees the suspended share');
select lives_ok($$ select public.reactivate_sled_share(
  (select id from public.sled_shares where user_id = '19000000-0000-0000-0000-000000000005' and suspended_at is not null)) $$,
  'the owner reactivates it manually');
:as_S
select is(private.sled_role('19a00000-0000-0000-0000-000000000001'), 'viewer', 'the reactivated share works again');

-- ---------------------------------------------------------------------------
-- Leaving keeps contributions, and their names
-- ---------------------------------------------------------------------------
:as_M
select lives_ok($$ select public.revoke_garage_member(
  (select id from public.garage_members where user_id = '19000000-0000-0000-0000-000000000003' and revoked_at is null)) $$,
  'a member can leave a garage voluntarily');
select is(private.sled_role('19a00000-0000-0000-0000-000000000001'), null, 'leaving removes access at once');
:as_O
select is((select created_by from public.sled_readings where id = '19c00000-0000-0000-0000-000000000001'),
  '19000000-0000-0000-0000-000000000003'::uuid, 'the record the member added stays, with its creator');
select ok(exists (select 1 from public.sled_contributors('19a00000-0000-0000-0000-000000000001')
                  where display_name = 'Mia Mechanic' and not is_owner),
  'the former member''s name is still shown in history');
:as_V
select ok(exists (select 1 from public.sled_contributors('19a00000-0000-0000-0000-000000000001') where display_name = 'Mia Mechanic'),
  'other members see contributor names');
select ok(exists (select 1 from public.sled_contributors('19a00000-0000-0000-0000-000000000001') where display_name = 'Olive Owner' and is_owner),
  'the owner is identified');
:as_U
select throws_ok($$ select * from public.sled_contributors('19a00000-0000-0000-0000-000000000001') $$,
  'P0002', null, 'unrelated users cannot list contributor names');
:as_X
select throws_ok($$ select * from public.sled_contributors('19a00000-0000-0000-0000-000000000001') $$,
  'P0002', null, 'removed members cannot list contributor names');

-- ---------------------------------------------------------------------------
-- The switch off: no new sharing, but every way out still works
-- ---------------------------------------------------------------------------
:as_O
insert into t select 'tokZG', token from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'zed19@example.com', 'viewer');
:as_admin
update private.sharing_settings set invitations_enabled = false;
:as_O
select is(public.sharing_invitations_enabled(), false, 'the screens can tell that invitations are off');
select throws_ok($$ select * from public.create_garage_invitation((select v::uuid from t where k = 'GA'), 'unrelated19@example.com', 'viewer') $$,
  '55000', 'Sharing invitations are not available yet.', 'off: no garage invitations');
select throws_ok($$ select * from public.create_sled_invitation('19a00000-0000-0000-0000-000000000002', 'unrelated19@example.com', 'viewer') $$,
  '55000', 'Sharing invitations are not available yet.', 'off: no snowmobile invitations');
select throws_ok($$ select * from public.reissue_garage_invitation((select id from public.garage_invitations where email = 'zed19@example.com' and revoked_at is null and accepted_at is null)) $$,
  '55000', 'Sharing invitations are not available yet.', 'off: no resending or new links (garage)');
select throws_ok($$ select * from public.reissue_sled_invitation((select id from public.sled_invitations where email = 'zed19@example.com' and revoked_at is null and accepted_at is null)) $$,
  '55000', 'Sharing invitations are not available yet.', 'off: no resending or new links (snowmobile)');
:as_Z
select throws_ok($$ select public.accept_garage_invitation((select v from t where k = 'tokZG')) $$,
  '55000', 'Sharing invitations are not available yet.', 'off: garage invitations cannot be accepted');
select throws_ok($$ select public.accept_sled_invitation((select v from t where k = 'tokZ2')) $$,
  '55000', 'Sharing invitations are not available yet.', 'off: snowmobile invitations cannot be accepted');
:as_O
select lives_ok($$ select public.revoke_garage_invitation((select id from public.garage_invitations where email = 'zed19@example.com' and revoked_at is null and accepted_at is null)) $$,
  'off: the owner can still cancel a garage invitation');
select lives_ok($$ select public.revoke_sled_invitation((select id from public.sled_invitations where email = 'zed19@example.com' and revoked_at is null and accepted_at is null)) $$,
  'off: the owner can still cancel a snowmobile invitation');
select lives_ok($$ select public.update_garage_member_role(
  (select id from public.garage_members where user_id = '19000000-0000-0000-0000-000000000007' and revoked_at is null), 'viewer') $$,
  'off: the owner can still reduce a member''s role');
select lives_ok($$ select public.update_sled_share_role(
  (select id from public.sled_shares where user_id = '19000000-0000-0000-0000-000000000005' and revoked_at is null), 'viewer') $$,
  'off: the owner can still change a snowmobile share''s role');
select lives_ok($$ select public.revoke_garage_member(
  (select id from public.garage_members where user_id = '19000000-0000-0000-0000-000000000002' and revoked_at is null)) $$,
  'off: the owner can still remove a member');
select lives_ok($$ select public.revoke_sled_share(
  (select id from public.sled_shares where user_id = '19000000-0000-0000-0000-000000000007' and revoked_at is null)) $$,
  'off: the owner can still remove a snowmobile share');
:as_V
select lives_ok($$ select public.revoke_garage_member(
  (select id from public.garage_members where user_id = '19000000-0000-0000-0000-000000000004' and revoked_at is null)) $$,
  'off: a member can still leave a garage');
:as_S
select lives_ok($$ select public.revoke_sled_share(
  (select id from public.sled_shares where user_id = '19000000-0000-0000-0000-000000000005' and revoked_at is null)) $$,
  'off: a shared user can still leave a snowmobile');
select is(pg_temp.visible_rows('19a00000-0000-0000-0000-000000000001'), 0::bigint, 'after leaving, nothing is readable');
:as_admin
update private.sharing_settings set invitations_enabled = true;

-- ---------------------------------------------------------------------------
-- Permission level at the time of each action (audit_log.actor_role)
-- ---------------------------------------------------------------------------
:as_admin
update public.sleds set notes = 'Changed by the database owner' where id = '19a00000-0000-0000-0000-000000000003';
select has_column('public', 'audit_log', 'actor_role', 'audit_log records the actor''s permission level');
select ok((select column_default is null from information_schema.columns
           where table_schema = 'public' and table_name = 'audit_log' and column_name = 'actor_role'),
  'no default: history from before Migration 19 is never back-filled (shown as Not recorded)');
select throws_ok($$ insert into public.audit_log (action, category, table_name, record_id, sled_id, actor_role)
  values ('insert', 'sled', 'sleds', gen_random_uuid(), '19a00000-0000-0000-0000-000000000001', 'admin') $$,
  '23514', null, 'only known permission levels can be recorded');
select is((select count(*)::int from public.audit_log where occurred_at = now() and actor_role is null), 0,
  'every change made since Migration 19 records a permission level');
select is((select actor_role from public.audit_log where table_name = 'sleds' and action = 'insert'
           and record_id = '19a00000-0000-0000-0000-000000000001'), 'owner', 'the owner adding a snowmobile: owner');
select is((select string_agg(distinct actor_role, ',') from public.audit_log where table_name = 'garage_invitations' and action = 'insert'),
  'owner', 'the owner inviting people to the garage: owner');
select is((select actor_role from public.audit_log where table_name = 'garage_members' and action = 'insert'
           and actor_id = '19000000-0000-0000-0000-000000000002'), 'editor', 'joining a garage as an editor: editor');
select is((select actor_role from public.audit_log where table_name = 'sleds' and action = 'update'
           and actor_id = '19000000-0000-0000-0000-000000000002' and 'notes' = any(changed_fields)),
  'editor', 'a garage editor''s edit stays recorded as editor after the role was lowered to viewer');
select is((select actor_role from public.audit_log where table_name = 'sled_readings' and action = 'insert'
           and record_id = '19c00000-0000-0000-0000-000000000001'), 'mechanic', 'a garage mechanic adding a record: mechanic');
select is((select actor_role from public.audit_log where table_name = 'sled_shares' and action = 'insert'
           and actor_id = '19000000-0000-0000-0000-000000000006'), 'editor',
  'garage viewer accepting a snowmobile editor share: the effective role, editor');
select is((select actor_role from public.audit_log where table_name = 'garage_members' and action = 'update'
           and actor_id = '19000000-0000-0000-0000-000000000003' and 'revoked_at' = any(changed_fields)),
  'mechanic', 'a mechanic leaving the garage: the role they held, mechanic');
select is((select actor_role from public.audit_log where table_name = 'sled_shares' and action = 'update'
           and actor_id = '19000000-0000-0000-0000-000000000005' and 'revoked_at' = any(changed_fields)),
  'viewer', 'a shared user leaving a snowmobile: the role they held, viewer');
select is((select string_agg(distinct actor_role, ',') from public.audit_log where table_name = 'garage_members' and action = 'update'
           and actor_id = '19000000-0000-0000-0000-000000000001'), 'owner', 'the owner changing roles and removing members: owner');
select is((select actor_role from public.audit_log where table_name = 'sleds' and action = 'update'
           and record_id = '19a00000-0000-0000-0000-000000000003' and actor_id is null), 'system',
  'a change with no signed-in user: system');

-- ---------------------------------------------------------------------------
-- Limits and guards
-- ---------------------------------------------------------------------------
:as_O
select lives_ok($$ select public.create_garage_invitation((select v::uuid from t where k = 'GB'), 'many' || n || '@example.com', 'viewer')
  from generate_series(1, 25) n $$, '25 pending invitations are allowed');
select throws_ok($$ select * from public.create_garage_invitation((select v::uuid from t where k = 'GB'), 'one-more@example.com', 'viewer') $$,
  '54000', null, 'the 26th pending garage invitation is refused');
:as_admin
select throws_ok($$ update public.garage_invitations set email = 'other@example.com' where garage_id = '19b00000-0000-0000-0000-00000000000b' $$,
  '42501', 'email cannot be changed.', 'an invitation''s email cannot be changed, even by the database owner');
select throws_ok($$ update public.garage_members set user_id = '19000000-0000-0000-0000-000000000008' $$,
  '42501', 'user_id cannot be changed.', 'a membership''s person cannot be changed');
select throws_ok($$ update public.garage_invitations set expires_at = now() + interval '1 year' $$,
  '42501', 'expires_at cannot be changed.', 'an invitation''s expiry cannot be extended in place');

-- Cleanup: the garage is purged with its members (deletion is never run here;
-- only the read-only cascade count is checked).
select is((private.cleanup_cascade_rows('garages', (select v::uuid from t where k = 'GA')) ->> 'garage_members')::int, 6,
  'purging a garage would remove its memberships with it');
select is(private.cleanup_registry_problems(), '{}'::text[], 'the cleanup registry still has no problems');

select * from finish();
rollback;
