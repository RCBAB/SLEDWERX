#!/usr/bin/env bash
# Tests supabase/rollback/20261202090000_rollback.sql against a THROWAWAY
# database that has Migrations 1-17 applied. It deletes every user in that
# database, so it must never point at the live project.
#
# It leaves the database at the Migration 16 state, so the Migration 16
# rollback test can run afterwards.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-17-rollback.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

ROLLBACK=supabase/rollback/20261202090000_rollback.sql
MIGRATION=supabase/migrations/20261202090000_sled_photo_zoom_range.sql
CONFIRM="set sledwerx.confirm_rollback = '20261202090000';"
USER_ID=99999999-9999-9999-9999-999999999917
OUT="$(mktemp)"
failures=0

psql_run() { $PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }
query() { psql_run -tA <<<"$1"; }
ok() { echo "ok - $1"; }
not_ok() { echo "not ok - $1"; failures=$((failures + 1)); }
check() { if eval "$1"; then ok "$2"; else not_ok "$2"; fi; }
rollback() { { echo "$CONFIRM"; cat "$ROLLBACK"; } | psql_run > "$OUT" 2>&1; }
reapply() {
  { echo "begin;"; cat "$MIGRATION";
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('20261202090000', 'sled_photo_zoom_range');";
    echo "commit;"; } | psql_run > "$OUT" 2>&1
}
as_user() { echo "set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$USER_ID\",\"role\":\"authenticated\"}';"; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
zoom_check() { query "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.sleds'::regclass and conname = 'sleds_photo_zoom_check';"; }
has_m17() { [[ "$(zoom_check)" == *"0.25"* ]] && echo 1 || echo 0; }
version_of() { query "select version from public.sleds where id = '$1';"; }
fingerprint() {
  query "
    select 'col '||table_name||'.'||column_name||' '||is_nullable||' '||coalesce(column_default,'') from information_schema.columns where table_schema in ('public', 'private')
    union all select 'pol '||tablename||' '||policyname||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies where schemaname in ('public','storage')
    union all select 'trg '||tgrelid::regclass::text||' '||tgname||' '||md5(pg_get_triggerdef(oid)) from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'public.%'
    union all select 'con '||conrelid::regclass::text||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint where connamespace = 'public'::regnamespace
    union all select 'fn '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')
    order by 1;"
}
data() { query "select md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by s.id), '')) from public.sleds s;"; }

check '! ls supabase/migrations | grep -qi rollback' "no rollback script is inside supabase/migrations/"
check '[[ "$(has_m17)" == "1" ]]' "Migration 17 is applied before the test"
BEFORE_OTHER="$(fingerprint | grep -v 'sleds_photo_zoom_check')"

# --- Refusals ---------------------------------------------------------------
if psql_run < "$ROLLBACK" > "$OUT" 2>&1; then not_ok "refuses to run without confirmation"; else
  check 'grep -q "Rollback not confirmed" "$OUT"' "refuses to run without confirmation"; fi
if { echo "set sledwerx.confirm_rollback = '20261201090000';"; cat supabase/rollback/20261201090000_rollback.sql; } | psql_run > "$OUT" 2>&1; then
  not_ok "Migration 16's rollback refuses while Migration 17 is applied"
else
  check 'grep -q "Roll back Migration 17 first" "$OUT"' "Migration 16's rollback refuses while Migration 17 is applied"
fi

query "insert into auth.users (id, email, email_confirmed_at) values ('$USER_ID', 'rollback17-test@example.com', now());" > /dev/null
SLED_ID="$(query "begin; $(as_user) select public.create_sled('Polaris', 'RMK', 2024, 500); commit;" | uuid_of)"
query "begin; $(as_user) update public.sleds set photo_path = '$SLED_ID/$(cat /proc/sys/kernel/random/uuid).jpg', version = $(version_of "$SLED_ID") where id = '$SLED_ID'; commit;" > /dev/null
query "begin; $(as_user) update public.sleds set photo_zoom = 0.5, photo_focus_x = 20, version = $(version_of "$SLED_ID") where id = '$SLED_ID'; commit;" > /dev/null
check '[[ "$(query "select photo_zoom from public.sleds where id = '\''$SLED_ID'\''")" == "0.50" ]]' "a photo is zoomed out to 0.5x"
if rollback; then not_ok "refuses while a photo is zoomed out below 1.0x"; else
  check 'grep -q "zoomed out below 1.0x" "$OUT"' "refuses while a photo is zoomed out below 1.0x"; fi
check '[[ "$(has_m17)" == "1" && "$(query "select photo_zoom from public.sleds where id = '\''$SLED_ID'\''")" == "0.50" ]]' \
  "nothing changed after the refusals (the framing isn't clamped)"

# Back to a zoom Migration 16 can hold.
query "begin; $(as_user) update public.sleds set photo_zoom = 1.5, version = $(version_of "$SLED_ID") where id = '$SLED_ID'; commit;" > /dev/null
DATA_BEFORE="$(data)"

# --- Rollback --------------------------------------------------------------
if rollback; then
  check 'grep -q "Rollback complete" "$OUT"' "rollback completes"
else
  not_ok "rollback completes"; cat "$OUT"
fi
check '[[ "$(zoom_check)" == "CHECK (((photo_zoom >= (1)::numeric) AND (photo_zoom <= (3)::numeric)))" ]]' "the zoom check is Migration 16's again"
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "every snowmobile (framing included) is unchanged"
check '[[ -z "$(query "select 1 from supabase_migrations.schema_migrations where version = '\''20261202090000'\''")" ]]' \
  "the Migration 17 history entry is removed"
check '[[ "$(fingerprint | grep -v sleds_photo_zoom_check)" == "$BEFORE_OTHER" ]]' "every other table, policy, trigger and function is exactly as before"
FIRST="$(fingerprint)"

# --- Re-apply, then roll back again ----------------------------------------
if reapply; then check '[[ "$(has_m17)" == "1" ]]' "Migration 17 re-applies cleanly"; else not_ok "Migration 17 re-applies cleanly"; cat "$OUT"; fi
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "re-applying changes no data"
if rollback; then
  check '[[ "$(fingerprint)" == "$FIRST" ]]' "a second rollback leaves exactly the same Migration 16 state"
else
  not_ok "a second rollback leaves exactly the same Migration 16 state"; cat "$OUT"
fi
query "delete from public.sleds where id = '$SLED_ID';" > /dev/null
query "delete from auth.users;" > /dev/null

rm -f "$OUT"
if [[ $failures -eq 0 ]]; then
  echo "All Migration 17 rollback checks passed."
else
  echo "$failures Migration 17 rollback check(s) failed."
  exit 1
fi
