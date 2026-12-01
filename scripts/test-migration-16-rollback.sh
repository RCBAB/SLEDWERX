#!/usr/bin/env bash
# Tests supabase/rollback/20261201090000_rollback.sql against a THROWAWAY
# database that has Migrations 1-16 applied. It deletes every user in that
# database, so it must never point at the live project.
#
# It leaves the database at the Migration 15 state, so the Migration 15
# rollback test can run afterwards.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-16-rollback.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

ROLLBACK=supabase/rollback/20261201090000_rollback.sql
MIGRATION=supabase/migrations/20261201090000_sled_photo_framing.sql
CONFIRM="set sledwerx.confirm_rollback = '20261201090000';"
USER_ID=99999999-9999-9999-9999-999999999916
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
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('20261201090000', 'sled_photo_framing');";
    echo "commit;"; } | psql_run > "$OUT" 2>&1
}
as_user() { echo "set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$USER_ID\",\"role\":\"authenticated\"}';"; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
has_m16() { query "select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'sleds' and column_name = 'photo_fit';"; }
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
M16_OBJECTS='photo_fit|photo_focus_x|photo_focus_y|photo_zoom|photo_framing|tg_sleds_photo_framing'
# Every snowmobile, without Migration 16's columns.
data() {
  query "select md5(coalesce(string_agg((to_jsonb(s) - 'photo_fit' - 'photo_focus_x' - 'photo_focus_y' - 'photo_zoom')::text, '|' order by s.id), ''))
         from public.sleds s;"
}

check '! ls supabase/migrations | grep -qi rollback' "no rollback script is inside supabase/migrations/"
check '[[ "$(has_m16)" == "1" ]]' "Migration 16 is applied before the test"
BEFORE_OTHER="$(fingerprint | grep -vE "$M16_OBJECTS")"

# --- Refusals ---------------------------------------------------------------
if psql_run < "$ROLLBACK" > "$OUT" 2>&1; then not_ok "refuses to run without confirmation"; else
  check 'grep -q "Rollback not confirmed" "$OUT"' "refuses to run without confirmation"; fi
if { echo "set sledwerx.confirm_rollback = '20261130090000';"; cat supabase/rollback/20261130090000_rollback.sql; } | psql_run > "$OUT" 2>&1; then
  not_ok "Migration 15's rollback refuses while Migration 16 is applied"
else
  check 'grep -q "Roll back Migration 16 first" "$OUT"' "Migration 15's rollback refuses while Migration 16 is applied"
fi
check '[[ "$(has_m16)" == "1" ]]' "nothing changed after the refusals"

# --- Data is kept ----------------------------------------------------------
query "insert into auth.users (id, email, email_confirmed_at) values ('$USER_ID', 'rollback16-test@example.com', now());" > /dev/null
SLED_ID="$(query "begin; $(as_user) select public.create_sled('Polaris', 'RMK', 2024, 500); commit;" | uuid_of)"
PHOTO="$SLED_ID/$(cat /proc/sys/kernel/random/uuid).jpg"
query "begin; $(as_user) update public.sleds set photo_path = '$PHOTO', version = 1 where id = '$SLED_ID'; commit;" > /dev/null
query "begin; $(as_user) update public.sleds set photo_fit = 'fill', photo_focus_x = 25, photo_focus_y = 70, photo_zoom = 2, version = 2 where id = '$SLED_ID'; commit;" > /dev/null
check '[[ "$(query "select photo_focus_x || '\''|'\'' || photo_zoom from public.sleds where id = '\''$SLED_ID'\''")" == "25.00|2.00" ]]' "a photo is framed"
DATA_BEFORE="$(data)"

# --- Rollback --------------------------------------------------------------
if rollback; then
  check 'grep -q "Rollback complete" "$OUT"' "rollback completes"
else
  not_ok "rollback completes"; cat "$OUT"
fi
check '[[ "$(has_m16)" == "0" ]]' "the framing columns are removed"
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "every snowmobile (photo included) is unchanged"
check '[[ "$(query "select photo_path from public.sleds where id = '\''$SLED_ID'\''")" == "$PHOTO" ]]' "the photo is kept"
check '[[ -z "$(query "select 1 from supabase_migrations.schema_migrations where version = '\''20261201090000'\''")" ]]' \
  "the Migration 16 history entry is removed"
check '[[ "$(fingerprint | grep -vE "$M16_OBJECTS")" == "$BEFORE_OTHER" ]]' "every other table, policy, trigger and function is exactly as before"
FIRST="$(fingerprint)"

# --- Re-apply, then roll back again ----------------------------------------
if reapply; then check '[[ "$(has_m16)" == "1" ]]' "Migration 16 re-applies cleanly"; else not_ok "Migration 16 re-applies cleanly"; cat "$OUT"; fi
check '[[ "$(query "select photo_fit || '\''|'\'' || photo_focus_x || '\''|'\'' || photo_focus_y || '\''|'\'' || photo_zoom from public.sleds where id = '\''$SLED_ID'\''")" == "fill|50.00|50.00|1.00" ]]' \
  "re-applying gives existing snowmobiles the default framing (today's look)"
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "re-applying changes no existing value"
if rollback; then
  check '[[ "$(fingerprint)" == "$FIRST" ]]' "a second rollback leaves exactly the same Migration 15 state"
else
  not_ok "a second rollback leaves exactly the same Migration 15 state"; cat "$OUT"
fi
query "delete from public.sleds where id = '$SLED_ID';" > /dev/null
query "delete from auth.users;" > /dev/null

rm -f "$OUT"
if [[ $failures -eq 0 ]]; then
  echo "All Migration 16 rollback checks passed."
else
  echo "$failures Migration 16 rollback check(s) failed."
  exit 1
fi
