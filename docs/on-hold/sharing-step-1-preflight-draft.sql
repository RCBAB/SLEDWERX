-- =============================================================================
-- SledWerx Migration 19, step 1 of 5: READ-ONLY PREFLIGHT.
--   20261204090000_sharing.sql (Item 7, Stage 1)
-- One SELECT. Reads only: nothing is created, changed or deleted.
-- Rows 1-28 must show ok = true. Rows 29-42 are the baseline to note down
-- (ok shows "baseline"); steps 2-4 compare with them.
-- No check depends on the database's sort order (collation): functions are
-- looked up by full signature, column lists are ordered by position, and
-- names are compared in the "C" collation.
-- =============================================================================
with
checks (n, area, check_name, expected, actual) as (
  values
  -- Migration history
  (1, 'History', 'Latest registered migration is Migration 18', '20261203090000',
     (select max(version) from supabase_migrations.schema_migrations)),
  (2, 'History', 'Migration 19 (20261204090000) not registered / Migration 18 registered once', '0 / 1',
     (select count(*)::text from supabase_migrations.schema_migrations where version = '20261204090000') || ' / ' ||
     (select count(*)::text from supabase_migrations.schema_migrations where version = '20261203090000')),
  -- Nothing Migration 19 creates exists yet
  (3, 'New objects', 'garage_members / garage_invitations / private.sharing_settings', 'absent / absent / absent',
     coalesce(to_regclass('public.garage_members')::text, 'absent') || ' / ' ||
     coalesce(to_regclass('public.garage_invitations')::text, 'absent') || ' / ' ||
     coalesce(to_regclass('private.sharing_settings')::text, 'absent')),
  (4, 'New objects', 'Functions Migration 19 adds (by name, public and private)', '0',
     (select count(*)::text from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      where s.nspname in ('public', 'private') and p.proname in (
        'reissue_sled_invitation', 'create_garage_invitation', 'reissue_garage_invitation', 'revoke_garage_invitation',
        'accept_garage_invitation', 'preview_invitation', 'record_invitation_email', 'update_garage_member_role',
        'revoke_garage_member', 'sharing_invitations_enabled', 'my_sled_roles', 'garage_sharing_overview',
        'sled_sharing_overview', 'sled_contributors', 'user_sled_share_role', 'member_garage_ids',
        'require_sharing_invitations', 'new_invitation_token', 'invitation_lifetime'))),
  (5, 'New objects', 'sled_invitations columns (count / names and types in order; no email delivery columns yet)', '15 / 604563ee7643b678cdeb924b593070fa',
     (select count(*)::text || ' / ' || md5(string_agg(column_name || ':' || data_type, ',' order by ordinal_position))
      from information_schema.columns where table_schema = 'public' and table_name = 'sled_invitations')),
  (6, 'New objects', 'Policies on garages (owner only today)', 'Owners can update their garages | Owners can view their garages | Users can create garages',
     (select string_agg(policyname, ' | ' order by policyname collate "C") from pg_policies where schemaname = 'public' and tablename = 'garages')),
  -- Functions Migration 19 replaces: exactly the expected current versions
  (7, 'Replaced', 'private.shared_sled_ids (Migration 1)', '88b399daff22bbbe506aaedff0a73036',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.shared_sled_ids(public.sled_share_role[])')), '(missing)')),
  (8, 'Replaced', 'private.sled_role (Migration 1)', 'd2acbbb0ac0e95f7381d06fd103f1093',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.sled_role(uuid)')), '(missing)')),
  (9, 'Replaced', 'private.connected_user_ids (Migration 1)', 'b64063ddc09b476f4a00f4a1d2d1da45',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.connected_user_ids()')), '(missing)')),
  (10, 'Replaced', 'private.tg_sharing_guard (Migration 1)', '46689e878830d9c2d101005ab66224db',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.tg_sharing_guard()')), '(missing)')),
  (11, 'Replaced', 'private.tg_sleds_guard (Migration 1)', 'a241a6a5247e693eb9b82c89016ffcf5',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.tg_sleds_guard()')), '(missing)')),
  (12, 'Replaced', 'private.tg_audit (Migration 2)', '934271e56abc626410901a5bec86a40f',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.tg_audit()')), '(missing)')),
  (13, 'Replaced', 'public.create_sled_invitation (Migration 1) / its arguments', '54114dd272d083b14cea1123eeec227c / p_sled_id uuid, p_email text, p_role sled_share_role, p_expires_in_days integer DEFAULT 7',
     coalesce((select md5(replace(prosrc, chr(13), '')) || ' / ' || pg_get_function_arguments(oid) from pg_proc
               where oid = to_regprocedure('public.create_sled_invitation(uuid,text,public.sled_share_role,integer)')), '(missing)')),
  (14, 'Replaced', 'public.accept_sled_invitation (Migration 1)', '7b0e0ce9418cd059fc3954b29cdbfcaf',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('public.accept_sled_invitation(text)')), '(missing)')),
  -- Functions Migration 19 relies on and does not change
  (15, 'Unchanged', 'private.has_sled_permission (the permission matrix)', '500962e2a389a886523a5b83fe459bd4',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.has_sled_permission(uuid,text)')), '(missing)')),
  (16, 'Unchanged', 'private.can_modify_sled_record (mechanics: own records)', 'bb15dfc181bce1d425ff4ed6b43b8b1d',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.can_modify_sled_record(uuid,uuid)')), '(missing)')),
  (17, 'Unchanged', 'private.owned_garage_ids', '98caf5d31f3bf4a7b36cda86fcf9aa68',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.owned_garage_ids()')), '(missing)')),
  (18, 'Unchanged', 'private.tg_stamp (row versions)', 'e764d197ee9986b0c0036449ef70cf8b',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.tg_stamp()')), '(missing)')),
  (19, 'Unchanged', 'private.tg_sleds_suspend_sharing (delete suspends shares)', 'd536cc4f0315a6bdd500b8902e13f9a3',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.tg_sleds_suspend_sharing()')), '(missing)')),
  (20, 'Unchanged', 'private.tg_cleanup_count_deletes / private.cleanup_registry_problems', '83f3550ea6a245c74989a92c22e6f8eb / 099c019f321e450b6d68ea4d71842a24',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.tg_cleanup_count_deletes()')), '(missing)') || ' / ' ||
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('private.cleanup_registry_problems()')), '(missing)')),
  (21, 'Unchanged', 'public.create_sled (adds snowmobiles; relies on the sleds guard)', 'd916d3fe65f4e8ef86edd3871ae793a1',
     coalesce((select md5(replace(prosrc, chr(13), '')) from pg_proc
               where oid = to_regprocedure('public.create_sled(text,text,integer,numeric,numeric,text,text,date,uuid)')), '(missing)')),
  (22, 'Unchanged', 'sled_share_role values in order', 'editor,mechanic,viewer',
     (select string_agg(enumlabel::text, ',' order by enumsortorder) from pg_enum where enumtypid = 'public.sled_share_role'::regtype)),
  (23, 'Unchanged', 'Triggers on sleds', 'audit,cleanup_count_deletes,guard,photo_framing,stamp,storage_claim_guard,suspend_sharing',
     (select string_agg(tgname::text, ',' order by tgname collate "C") from pg_trigger where tgrelid = 'public.sleds'::regclass and not tgisinternal)),
  (24, 'Unchanged', 'Signed-in users: read-only on shares and invitations (select / insert / update)', 'true / false / false',
     (has_table_privilege('authenticated', 'public.sled_shares', 'select') and has_table_privilege('authenticated', 'public.sled_invitations', 'select'))::text || ' / ' ||
     (has_table_privilege('authenticated', 'public.sled_shares', 'insert') or has_table_privilege('authenticated', 'public.sled_invitations', 'insert'))::text || ' / ' ||
     (has_table_privilege('authenticated', 'public.sled_shares', 'update') or has_table_privilege('authenticated', 'public.sled_invitations', 'update'))::text),
  -- Cleanup
  (25, 'Cleanup', 'Registry (rows / highest sort order / fingerprint; no garage_ rows, 32 and 33 free)', '20 / 50 / 986a011d730fe43913acb62045e435a6',
     (select count(*)::text || ' / ' || max(sort_order)::text || ' / ' ||
             md5(string_agg(table_name || ':' || sort_order || ':' || expiry || ':' || result_key, ',' order by sort_order))
      from private.cleanup_record_tables)),
  (26, 'Cleanup', 'Registry problems', '0',
     (select cardinality(private.cleanup_registry_problems())::text)),
  (27, 'Cleanup', 'Deletion enabled / retention enabled (both must stay off)', 'false / false',
     (select deletion_enabled::text || ' / ' || retention_enabled::text from private.cleanup_settings)),
  (28, 'Audit', 'audit_log columns (no actor_role yet; Migration 19 adds it, unfilled for existing history)',
     'id,occurred_at,actor_id,action,category,table_name,record_id,record_created_by,garage_id,sled_id,changed_fields,old_data,new_data,library_owner_id',
     (select string_agg(column_name::text, ',' order by ordinal_position) from information_schema.columns
      where table_schema = 'public' and table_name = 'audit_log')),
  -- Baseline (note these down; steps 2-4 compare with them)
  (29, 'Baseline', 'Snowmobile shares: total / active / suspended / revoked', null,
     (select count(*)::text || ' / ' || count(*) filter (where revoked_at is null and suspended_at is null)::text || ' / ' ||
             count(*) filter (where revoked_at is null and suspended_at is not null)::text || ' / ' ||
             count(*) filter (where revoked_at is not null)::text from public.sled_shares)),
  (30, 'Baseline', 'Snowmobile invitations: total / pending / expired unanswered / accepted / cancelled', null,
     (select count(*)::text || ' / ' ||
             count(*) filter (where accepted_at is null and revoked_at is null and expires_at > now())::text || ' / ' ||
             count(*) filter (where accepted_at is null and revoked_at is null and expires_at <= now())::text || ' / ' ||
             count(*) filter (where accepted_at is not null)::text || ' / ' ||
             count(*) filter (where revoked_at is not null)::text from public.sled_invitations)),
  (31, 'Baseline', 'Active shares on snowmobiles not in Recently Deleted (people with shared access today)', null,
     (select count(*)::text from public.sled_shares sh join public.sleds s on s.id = sh.sled_id
      where sh.revoked_at is null and sh.suspended_at is null and s.deleted_at is null)),
  (32, 'Baseline', 'Snowmobile shares fingerprint (every column; must not change)', null,
     (select coalesce(md5(string_agg(to_jsonb(x)::text, ',' order by x.id)), '(no rows)') from public.sled_shares x)),
  (33, 'Baseline', 'Snowmobile invitations fingerprint (every column except the two Migration 19 adds; must not change)', null,
     (select coalesce(md5(string_agg((to_jsonb(x) - 'email_sent_at' - 'email_failed_at')::text, ',' order by x.id)), '(no rows)')
      from public.sled_invitations x)),
  (34, 'Baseline', 'Garages: total / in Recently Deleted', null,
     (select count(*)::text || ' / ' || count(*) filter (where deleted_at is not null)::text from public.garages)),
  (35, 'Baseline', 'Garages fingerprint (every column)', null,
     (select coalesce(md5(string_agg(to_jsonb(x)::text, ',' order by x.id)), '(no rows)') from public.garages x)),
  (36, 'Baseline', 'Snowmobiles: total / in Recently Deleted', null,
     (select count(*)::text || ' / ' || count(*) filter (where deleted_at is not null)::text from public.sleds)),
  (37, 'Baseline', 'Snowmobiles fingerprint (every column)', null,
     (select coalesce(md5(string_agg(to_jsonb(x)::text, ',' order by x.id)), '(no rows)') from public.sleds x)),
  (38, 'Baseline', 'Accounts / profiles', null,
     (select count(*)::text from auth.users) || ' / ' || (select count(*)::text from public.profiles)),
  (39, 'Baseline', 'Audit history entries: total / sharing category', null,
     (select count(*)::text || ' / ' || count(*) filter (where category = 'sharing')::text from public.audit_log)),
  (40, 'Baseline', 'Audit history fingerprint (must not change)', null,
     (select coalesce(md5(string_agg(id::text || ':' || coalesce(record_id::text, '') || ':' || coalesce(actor_id::text, ''), ',' order by id)), '(no rows)')
      from public.audit_log)),
  (41, 'Baseline', 'Cleanup candidates recorded by report runs (unchanged by Migration 19)', null,
     (select count(*)::text from private.cleanup_candidates)),
  (42, 'Baseline', 'Database time (UTC)', null, to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI'))
)
select n, area, check_name, expected, actual,
       case when expected is null then 'baseline' else (actual is not distinct from expected)::text end as ok
from checks
order by n;
