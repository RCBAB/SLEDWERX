#!/usr/bin/env bash
# Tests supabase/rollback/20261130090000_rollback.sql against a THROWAWAY
# database that has Migrations 1-15 applied. It deletes every user in that
# database, so it must never point at the live project.
#
# It leaves the database at the Migration 14 state, so the Migration 14
# rollback test can run afterwards.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-15-rollback.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

ROLLBACK=supabase/rollback/20261130090000_rollback.sql
MIGRATION=supabase/migrations/20261130090000_suspension_setup_management.sql
M7=supabase/migrations/20261121090000_suspension_tuning.sql
M9=supabase/migrations/20261123090000_suspension_quick_tune.sql
CONFIRM="set sledwerx.confirm_rollback = '20261130090000';"
USER_ID=99999999-9999-9999-9999-999999999915
OUT="$(mktemp)"
failures=0

psql_run() { $PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }
query() { psql_run -tA <<<"$1"; }
ok() { echo "ok - $1"; }
not_ok() { echo "not ok - $1"; failures=$((failures + 1)); }
check() { if eval "$1"; then ok "$2"; else not_ok "$2"; fi; }
rollback() { { echo "$CONFIRM"; cat "$ROLLBACK"; } | psql_run > "$OUT" 2>&1; }
refused() { # $1 = expected message, $2 = description
  EXPECTED="$1"
  if rollback; then not_ok "$2"; else check 'grep -q "$EXPECTED" "$OUT"' "$2"; fi
}
reapply() {
  { echo "begin;"; cat "$MIGRATION";
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('20261130090000', 'suspension_setup_management');";
    echo "commit;"; } | psql_run > "$OUT" 2>&1
}
as_user() { echo "set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$USER_ID\",\"role\":\"authenticated\"}';"; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
has_m15() { query "select count(*) from information_schema.columns where table_name = 'suspension_revisions' and column_name = 'is_draft';"; }
fingerprint() {
  query "
    select 'col '||table_name||'.'||column_name||' '||is_nullable from information_schema.columns where table_schema in ('public', 'private')
    union all select 'pol '||tablename||' '||policyname||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies where schemaname in ('public','storage')
    union all select 'trg '||tgrelid::regclass::text||' '||tgname||' '||md5(pg_get_triggerdef(oid)) from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'public.%'
    union all select 'con '||conrelid::regclass::text||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint where connamespace = 'public'::regnamespace
    union all select 'idx '||indexrelid::regclass::text||' '||md5(pg_get_indexdef(indexrelid)) from pg_index where indrelid::regclass::text like 'public.%'
    union all select 'fn '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')
    order by 1;"
}
# Everything Migration 15 touches, by name (its functions, triggers, indexes and the restored_from foreign key).
M15_OBJECTS='suspension_setup_numbers|suspension_revisions|suspension_feedback|suspension_setups|suspension_snapshot|suspension_has_trails|activate_suspension_configuration|_suspension_draft|delete_suspension_'
# The source text of a function body as Migrations 7 and 9 wrote it.
source_md5() {
  python3 - "$1" "$2" <<'EOF'
import hashlib, sys
s = open(sys.argv[1]).read()
i = s.index(sys.argv[2]); i = s.index("$$", i) + 2; j = s.index("$$", i)
print(hashlib.md5(s[i:j].encode()).hexdigest())
EOF
}
prosrc_md5() { query "select md5(prosrc) from pg_proc where oid = to_regprocedure('$1');"; }
# All suspension data, without Migration 15's column.
data() {
  query "
    select md5(coalesce(string_agg(x, '|' order by x), '')) from (
      select (to_jsonb(r) - 'is_draft')::text as x from public.suspension_revisions r
      union all select to_jsonb(s)::text from public.suspension_setups s
      union all select to_jsonb(st)::text from public.sled_suspension_state st
      union all select to_jsonb(f)::text from public.suspension_feedback f
      union all select to_jsonb(p)::text from public.sled_measurement_photos p) s;"
}

check '! ls supabase/migrations | grep -qi rollback' "no rollback script is inside supabase/migrations/"
check '[[ "$(has_m15)" == "1" ]]' "Migration 15 is applied before the test"
BEFORE_OTHER="$(fingerprint | grep -vE "$M15_OBJECTS")"

# --- Refusals ---------------------------------------------------------------
if psql_run < "$ROLLBACK" > "$OUT" 2>&1; then not_ok "refuses to run without confirmation"; else
  check 'grep -q "Rollback not confirmed" "$OUT"' "refuses to run without confirmation"; fi
if { echo "set sledwerx.confirm_rollback = '20261128090000';"; cat supabase/rollback/20261128090000_rollback.sql; } | psql_run > "$OUT" 2>&1; then
  not_ok "Migration 14's rollback refuses while Migration 15 is applied"
else
  check 'grep -q "Roll back Migration 15 first" "$OUT"' "Migration 14's rollback refuses while Migration 15 is applied"
fi

query "insert into auth.users (id, email, email_confirmed_at) values ('$USER_ID', 'rollback15-test@example.com', now());" > /dev/null
SLED_ID="$(query "begin; $(as_user) select public.create_sled('Polaris', 'Khaos', 2025, 500); commit;" | uuid_of)"
SETTING="$(query "begin; $(as_user) insert into public.suspension_settings (sled_id, name, zone, unit) values ('$SLED_ID', 'Spring', 'rear_rear_shock', 'in') returning id; commit;" | uuid_of)"
save_draft() { query "begin; $(as_user) select public.save_suspension_draft('$SLED_ID', '{\"$SETTING\": \"$1\"}'); commit;" | uuid_of; }
finalize() { query "begin; $(as_user) select public.finalize_suspension_draft('$1', $(version_of "$1"), true); commit;" > /dev/null; }
adjust() {
  query "begin; $(as_user) select public.save_suspension_configuration('$SLED_ID', '$1', '{\"$SETTING\": \"$2\"}', null, null, null, null, null, gen_random_uuid(), null); commit;" | uuid_of
}
version_of() { query "select version from public.suspension_revisions where id = '$1';"; }

# A draft (also in Recently Deleted).
DRAFT="$(save_draft 11)"
refused "initial setup draft" "refuses while an initial setup draft exists"
query "update public.suspension_revisions set deleted_at = now() where id = '$DRAFT';" > /dev/null
refused "initial setup draft" "refuses while a discarded draft is in Recently Deleted"
query "delete from public.suspension_revisions where id = '$DRAFT';" > /dev/null

# A Trail deleted on its own.
DRAFT="$(save_draft 11)"; finalize "$DRAFT"
T2="$(adjust "$DRAFT" 12)"
query "begin; $(as_user) select public.delete_suspension_trail('$DRAFT', $(version_of "$DRAFT")); commit;" > /dev/null
refused "deleted on their own" "refuses while a Trail was deleted on its own"
reset_sled() {
  query "update public.sled_suspension_state set active_revision_id = null where sled_id = '$SLED_ID';" > /dev/null
  query "delete from public.suspension_setups where sled_id = '$SLED_ID';" > /dev/null
}
reset_sled

# The setup started again at Trail 1 (Trail 1 is now used twice; the first one is in a deleted setup).
DRAFT="$(save_draft 11)"; finalize "$DRAFT"
query "begin; $(as_user) select public.delete_suspension_setup('$SLED_ID', true); commit;" > /dev/null
NEW="$(save_draft 13)"; finalize "$NEW"
refused "used twice" "refuses while a Trail number is used twice on a snowmobile"
check '[[ "$(has_m15)" == "1" ]]' "nothing changed after the refusals"

# Back to data only Migrations 1-14 could hold: one setup with Trails 1 and 2.
reset_sled
DRAFT="$(save_draft 11)"; finalize "$DRAFT"
T2="$(adjust "$DRAFT" 12)"
query "begin; $(as_user) insert into public.suspension_feedback (revision_id, sled_id, rating) values ('$T2', '$SLED_ID', 'liked'); commit;" > /dev/null
check '[[ "$(query "select string_agg(config_number::text, '\'','\'' order by config_number) from public.suspension_revisions where sled_id = '\''$SLED_ID'\''")" == "1,2" ]]' \
  "the test snowmobile has Trails 1 and 2"
DATA_BEFORE="$(data)"

# --- Rollback --------------------------------------------------------------
if rollback; then
  check 'grep -q "Rollback complete" "$OUT"' "rollback completes"
else
  not_ok "rollback completes"; cat "$OUT"
fi
check '[[ "$(has_m15)" == "0" ]]' "the is_draft column is removed"
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "setups, Trails, the active Trail, evaluations and photos are unchanged"
check '[[ "$(query "select is_nullable from information_schema.columns where table_name = '\''suspension_revisions'\'' and column_name = '\''config_number'\''")" == "NO" ]]' \
  "config_number is required again"
check '[[ "$(query "select pg_get_indexdef('\''public.suspension_revisions_config_number_uniq'\''::regclass)")" == *"(sled_id, config_number)" ]]' \
  "Trail numbers are unique per snowmobile again"
check '[[ "$(query "select count(*) from pg_constraint where conname = '\''suspension_revisions_restored_from_revision_id_fkey'\''")" == "1" ]]' \
  "the restored_from foreign key is back"
check '[[ "$(query "select pg_get_triggerdef(oid) from pg_trigger where tgname = '\''number'\''")" == *"BEFORE INSERT ON public.suspension_revisions"* ]]' \
  "the numbering trigger fires on insert only again"
check '[[ "$(prosrc_md5 "private.tg_suspension_revisions_check()")" == "$(source_md5 "$M7" "create function private.tg_suspension_revisions_check()")" ]]' \
  "the revision check is exactly Migration 7's"
check '[[ "$(prosrc_md5 "private.tg_suspension_feedback_check()")" == "$(source_md5 "$M7" "create function private.tg_suspension_feedback_check()")" ]]' \
  "the evaluation check is exactly Migration 7's"
check '[[ "$(prosrc_md5 "private.tg_suspension_revisions_number()")" == "$(source_md5 "$M9" "create function private.tg_suspension_revisions_number()")" ]]' \
  "numbering is exactly Migration 9's"
check '[[ "$(prosrc_md5 "public.activate_suspension_configuration(uuid,boolean)")" == "$(source_md5 "$M9" "create function public.activate_suspension_configuration(")" ]]' \
  "activate_suspension_configuration is exactly Migration 9's"
check '[[ "$(query "select to_regclass('\''private.suspension_setup_numbers'\'') is null")" == "t" ]]' "the Trail number counter is removed"
check '[[ -z "$(query "select 1 from supabase_migrations.schema_migrations where version = '\''20261130090000'\''")" ]]' \
  "the Migration 15 history entry is removed"
check '[[ "$(fingerprint | grep -vE "$M15_OBJECTS")" == "$BEFORE_OTHER" ]]' "every other table, policy, trigger and function is exactly as before"
FIRST="$(fingerprint)"
T3="$(adjust "$T2" 13)"
check '[[ "$(query "select config_number from public.suspension_revisions where id = '\''$T3'\''")" == "3" ]]' "a new Trail still gets the next number"
query "delete from public.suspension_revisions where id = '$T3';" > /dev/null
query "update public.sled_suspension_state set active_revision_id = '$T2' where sled_id = '$SLED_ID';" > /dev/null
DATA_AFTER="$(data)"

# --- Re-apply, then roll back again ----------------------------------------
if reapply; then check '[[ "$(has_m15)" == "1" ]]' "Migration 15 re-applies cleanly"; else not_ok "Migration 15 re-applies cleanly"; cat "$OUT"; fi
check '[[ "$(query "select count(*) from public.suspension_revisions where is_draft")" == "0" ]]' "re-applying marks every existing Trail as finalized"
check '[[ "$(data)" == "$DATA_AFTER" ]]' "re-applying changes no data"
if rollback; then
  check '[[ "$(fingerprint)" == "$FIRST" ]]' "a second rollback leaves exactly the same Migration 14 state"
else
  not_ok "a second rollback leaves exactly the same Migration 14 state"; cat "$OUT"
fi
query "delete from public.sleds where id = '$SLED_ID';" > /dev/null
query "delete from auth.users;" > /dev/null

rm -f "$OUT"
if [[ $failures -eq 0 ]]; then
  echo "All Migration 15 rollback checks passed."
else
  echo "$failures Migration 15 rollback check(s) failed."
  exit 1
fi
