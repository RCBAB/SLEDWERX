#!/usr/bin/env bash
# Tests supabase/rollback/20261204090000_rollback.sql against a THROWAWAY
# database that has Migrations 1-19 applied. It deletes every user in that
# database, so it must never point at the live project.
#
# It creates real sharing data (a snowmobile share and invitation, a garage
# membership and invitation), then checks that the rollback:
#   * refuses without confirmation, and refuses while garage sharing exists
#     unless that is explicitly discarded (changing nothing either time);
#   * removes everything Migration 19 added;
#   * puts back the replaced functions exactly as Migrations 1 and 2 define
#     them (byte-for-byte function bodies);
#   * keeps every snowmobile share and invitation unchanged, and the share
#     keeps working;
#   * can be re-applied and rolled back again to exactly the same state.
# It leaves the database at the Migration 18 state, so the Migration 18
# rollback test can run afterwards.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-19-rollback.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

ROLLBACK=supabase/rollback/20261204090000_rollback.sql
MIGRATION=supabase/migrations/20261204090000_sharing.sql
M1=supabase/migrations/20261112180000_foundation_garages_sleds_sharing.sql
M2=supabase/migrations/20261112210000_maintenance_logbook.sql
CONFIRM="set sledwerx.confirm_rollback = '20261204090000';"
DISCARD="set sledwerx.rollback_discard_garage_sharing = 'yes';"
OWNER=99999999-9999-9999-9999-999999999191
SHARED=99999999-9999-9999-9999-999999999192
MEMBER=99999999-9999-9999-9999-999999999193
OUT="$(mktemp)"
failures=0

psql_run() { $PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }
query() { psql_run -tA <<<"$1"; }
ok() { echo "ok - $1"; }
not_ok() { echo "not ok - $1"; failures=$((failures + 1)); }
check() { if eval "$1"; then ok "$2"; else not_ok "$2"; fi; }
rollback() { { echo "$CONFIRM"; echo "${1:-}"; cat "$ROLLBACK"; } | psql_run > "$OUT" 2>&1; }
reapply() {
  { echo "begin;"; cat "$MIGRATION";
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('20261204090000', 'sharing');";
    echo "commit;"; } | psql_run > "$OUT" 2>&1
}
as_user() { query "begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}'; $2 commit;"; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
has_m19() { [[ -n "$(query "select to_regclass('public.garage_members');")" ]] && echo 1 || echo 0; }
# Snowmobile sharing data, without the two columns the rollback drops.
sharing_data() {
  query "select md5(concat_ws('|',
    (select string_agg((to_jsonb(x) - 'email_sent_at' - 'email_failed_at')::text, ',' order by x.id) from public.sled_invitations x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.sled_shares x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.sleds x)));"
}
fingerprint() {
  query "
    select 'col '||table_name||'.'||column_name||' '||data_type||' '||is_nullable||' '||coalesce(column_default,'') from information_schema.columns where table_schema in ('public', 'private')
    union all select 'pol '||tablename||' '||policyname||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies where schemaname in ('public','storage')
    union all select 'trg '||tgrelid::regclass::text||' '||tgname||' '||md5(pg_get_triggerdef(oid)) from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'public.%'
    union all select 'con '||conrelid::regclass::text||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint where connamespace = 'public'::regnamespace
    union all select 'idx '||indexrelid::regclass::text||' '||md5(pg_get_indexdef(indexrelid)) from pg_index where indrelid::regclass::text like 'public.%'
    union all select 'fn '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid))||' '||coalesce(p.proacl::text,'')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')
    union all select 'reg '||table_name||' '||sort_order||' '||expiry||' '||result_key from private.cleanup_record_tables
    union all select 'grant '||grantee||' '||table_name||' '||privilege_type from information_schema.role_table_grants where table_schema in ('public', 'private')
    order by 1;"
}
# The function body in the database equals the one in the migration file.
same_source() {
  [[ "$(query "select md5(prosrc) from pg_proc where oid = '$2'::regprocedure;")" == "$(python3 scripts/function-source-md5.py "$1" "${2%%(*}")" ]]
}

check '! ls supabase/migrations | grep -qi rollback' "no rollback script is inside supabase/migrations/"
check '[[ "$(has_m19)" == "1" ]]' "Migration 19 is applied before the test"
query "update private.sharing_settings set invitations_enabled = true;" > /dev/null

# --- Sharing data, created as in the app --------------------------------------
query "insert into auth.users (id, email, email_confirmed_at) values
  ('$OWNER', 'rollback19-owner@example.com', now()),
  ('$SHARED', 'rollback19-shared@example.com', now()),
  ('$MEMBER', 'rollback19-member@example.com', now());" > /dev/null
SLED="$(as_user "$OWNER" "select public.create_sled('Polaris', 'RMK', 2024, 0, 0);" | uuid_of)"
GARAGE="$(query "select garage_id from public.sleds where id = '$SLED';")"
TOKEN_SHARED="$(as_user "$OWNER" "select token from public.create_sled_invitation('$SLED', 'rollback19-shared@example.com', 'editor');" | tail -1)"
as_user "$OWNER" "select public.create_sled_invitation('$SLED', 'rollback19-pending@example.com', 'viewer');" > /dev/null
as_user "$SHARED" "select public.accept_sled_invitation('$TOKEN_SHARED');" > /dev/null
TOKEN_MEMBER="$(as_user "$OWNER" "select token from public.create_garage_invitation('$GARAGE', 'rollback19-member@example.com', 'viewer');" | tail -1)"
as_user "$MEMBER" "select public.accept_garage_invitation('$TOKEN_MEMBER');" > /dev/null
as_user "$OWNER" "select public.create_garage_invitation('$GARAGE', 'rollback19-other@example.com', 'mechanic');" > /dev/null
check '[[ "$(as_user "$MEMBER" "select private.sled_role('"'$SLED'"');" | tail -1)" == "viewer" ]]' "Migration 19: the garage member can use the snowmobile"
check '[[ "$(query "select actor_role from public.audit_log where table_name = '\''garage_members'\'' and action = '\''insert'\'' and actor_id = '\''$MEMBER'\''")" == "viewer" ]]' "Migration 19: the audit log records the permission level at the time (viewer joining)"
BEFORE_SCHEMA="$(fingerprint)"
DATA_BEFORE="$(sharing_data)"

# --- Refusals -----------------------------------------------------------------
if psql_run < "$ROLLBACK" > "$OUT" 2>&1; then not_ok "refuses to run without confirmation"; else
  check 'grep -q "Rollback not confirmed" "$OUT"' "refuses to run without confirmation"; fi
check '[[ "$(fingerprint)" == "$BEFORE_SCHEMA" && "$(sharing_data)" == "$DATA_BEFORE" ]]' "nothing changed after the refusal"
if rollback; then not_ok "refuses while garage memberships or invitations exist"; else
  check 'grep -q "Garage memberships or invitations exist (1 memberships, 2 invitations)" "$OUT"' "refuses while garage memberships or invitations exist"; fi
check '[[ "$(fingerprint)" == "$BEFORE_SCHEMA" && "$(has_m19)" == "1" ]]' "nothing changed after that refusal either"

# --- Rollback ---------------------------------------------------------------
if rollback "$DISCARD"; then
  check 'grep -q "Rollback complete" "$OUT"' "rollback completes when garage sharing is explicitly discarded"
else
  not_ok "rollback completes when garage sharing is explicitly discarded"; cat "$OUT"
fi
check '[[ "$(has_m19)" == "0" ]]' "garage_members and garage_invitations are removed"
check '[[ -z "$(query "select to_regclass('\''private.sharing_settings'\'');")" ]]' "the sharing switch is removed"
check '[[ -z "$(query "select 1 from supabase_migrations.schema_migrations where version = '\''20261204090000'\''")" ]]' \
  "the Migration 19 history entry is removed"
check '[[ "$(query "select count(*) from public.audit_log where table_name like '\''garage\\_%'\''")" == "0" ]]' "garage sharing history is removed with it"
check '[[ "$(query "select count(*) from private.cleanup_record_tables where table_name like '\''garage\\_%'\''")" == "0" ]]' "the cleanup registry rows are removed"
check '[[ "$(query "select cardinality(private.cleanup_registry_problems())")" == "0" ]]' "the cleanup registry has no problems"
check '[[ -z "$(query "select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('\''public'\'','\''private'\'') and p.proname in ('\''reissue_sled_invitation'\'','\''create_garage_invitation'\'','\''reissue_garage_invitation'\'','\''revoke_garage_invitation'\'','\''accept_garage_invitation'\'','\''preview_invitation'\'','\''record_invitation_email'\'','\''update_garage_member_role'\'','\''revoke_garage_member'\'','\''sharing_invitations_enabled'\'','\''my_sled_roles'\'','\''garage_sharing_overview'\'','\''sled_sharing_overview'\'','\''sled_contributors'\'','\''user_sled_share_role'\'','\''member_garage_ids'\'','\''require_sharing_invitations'\'','\''new_invitation_token'\'','\''invitation_lifetime'\'')")" ]]' \
  "every function Migration 19 added is removed"
for fn in 'private.shared_sled_ids(public.sled_share_role[])' 'private.sled_role(uuid)' 'private.connected_user_ids()' \
          'private.tg_sharing_guard()' 'private.tg_sleds_guard()' \
          'public.create_sled_invitation(uuid,text,public.sled_share_role,integer)' 'public.accept_sled_invitation(text)'; do
  check 'same_source "$M1" "$fn"' "$fn is exactly Migration 1's again"
done
check 'same_source "$M2" "private.tg_audit()"' "private.tg_audit() is exactly Migration 2's again"
check '[[ "$(query "select pg_get_function_arguments('\''public.create_sled_invitation(uuid,text,public.sled_share_role,integer)'\''::regprocedure)")" == *"DEFAULT 7"* ]]' \
  "create_sled_invitation's 7-day default is back"
check '[[ "$(query "select count(*) from information_schema.columns where table_schema = '\''public'\'' and table_name = '\''audit_log'\'' and column_name = '\''actor_role'\''")" == "0" ]]' "audit_log.actor_role is removed"
check '[[ "$(query "select count(*) from public.audit_log where sled_id = '\''$SLED'\''")" != "0" ]]' "the snowmobile's audit history is kept"
check '[[ "$(sharing_data)" == "$DATA_BEFORE" ]]' "every snowmobile share, invitation and snowmobile is unchanged"
check '[[ "$(as_user "$SHARED" "select private.sled_role('"'$SLED'"');" | tail -1)" == "editor" ]]' "the snowmobile share still works"
check '[[ -z "$(as_user "$MEMBER" "select private.sled_role('"'$SLED'"');" | tail -1)" ]]' "the discarded garage membership grants nothing"
FIRST="$(fingerprint)"

# --- Re-apply, then roll back again ----------------------------------------
if reapply; then check '[[ "$(has_m19)" == "1" ]]' "Migration 19 re-applies cleanly"; else not_ok "Migration 19 re-applies cleanly"; cat "$OUT"; fi
check '[[ "$(query "select invitations_enabled from private.sharing_settings")" == "f" ]]' "re-applied: invitations start off"
check '[[ "$(sharing_data)" == "$DATA_BEFORE" ]]' "re-applying changes no data"
check '[[ "$(as_user "$SHARED" "select private.sled_role('"'$SLED'"');" | tail -1)" == "editor" ]]' "re-applied: the snowmobile share still works"
check '[[ "$(query "select count(*) from public.audit_log where actor_role is not null")" == "0" ]]' \
  "re-applied: history recorded before Migration 19 has no permission level (shown as Not recorded, never inferred)"
as_user "$SHARED" "update public.sleds set notes = 'Changed by the editor' where id = '$SLED';" > /dev/null
check '[[ "$(query "select actor_role from public.audit_log where table_name = '\''sleds'\'' and action = '\''update'\'' and actor_id = '\''$SHARED'\''")" == "editor" ]]' \
  "re-applied: new changes record the permission level (editor)"
query "update public.sleds set notes = null where id = '$SLED';" > /dev/null
if rollback; then
  check '[[ "$(fingerprint)" == "$FIRST" ]]' "a second rollback (no garage sharing to discard) leaves exactly the same Migration 18 state"
else
  not_ok "a second rollback (no garage sharing to discard) leaves exactly the same Migration 18 state"; cat "$OUT"
fi
query "delete from public.sleds where id = '$SLED'; delete from auth.users;" > /dev/null

rm -f "$OUT"
if [[ $failures -eq 0 ]]; then
  echo "All Migration 19 rollback checks passed."
else
  echo "$failures Migration 19 rollback check(s) failed."
  exit 1
fi
