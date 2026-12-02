#!/usr/bin/env bash
# Tests supabase/rollback/20261203090000_rollback.sql against a THROWAWAY
# database that has Migrations 1-18 applied. It deletes every user in that
# database, so it must never point at the live project.
#
# It reproduces the Every Mileage Update bug with real (separately timed)
# saves, then checks that the rollback restores Migration 14's board exactly:
# only Every Mileage Update changes; every other schedule's board row, and all
# data, are identical. It leaves the database at the Migration 17 state, so
# the Migration 17 rollback test can run afterwards.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-18-rollback.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

ROLLBACK=supabase/rollback/20261203090000_rollback.sql
MIGRATION=supabase/migrations/20261203090000_every_mileage_update.sql
CONFIRM="set sledwerx.confirm_rollback = '20261203090000';"
USER_ID=99999999-9999-9999-9999-999999999918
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
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('20261203090000', 'every_mileage_update');";
    echo "commit;"; } | psql_run > "$OUT" 2>&1
}
# One save as the signed-in owner, in its own transaction (so its time is its own).
as_owner() { query "begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$USER_ID\",\"role\":\"authenticated\"}'; $1 commit;"; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
has_m18() { [[ "$(query "select pg_get_viewdef('public.maintenance_board'::regclass) like '%basis_reading_mi%';")" == "t" ]] && echo 1 || echo 0; }
statuses() { query "select string_agg(task_name || '=' || inspect_status, ' ' order by task_name) from public.maintenance_board where sled_id = '$SLED' and task_name in ('A', 'B');"; }
# Every board row of the other schedules (all columns), and all the data the board reads.
others() { query "select md5(string_agg(to_jsonb(b)::text, '|' order by b.plan_id)) from public.maintenance_board b where b.sled_id = '$SLED' and b.task_name not in ('A', 'B');"; }
data() {
  query "select md5(concat_ws('|',
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.sled_readings x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.maintenance_entries x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.maintenance_entry_tasks x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.maintenance_plans x)));"
}
fingerprint() {
  query "
    select 'col '||table_name||'.'||column_name||' '||data_type||' '||is_nullable||' '||coalesce(column_default,'') from information_schema.columns where table_schema in ('public', 'private')
    union all select 'pol '||tablename||' '||policyname||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies where schemaname in ('public','storage')
    union all select 'trg '||tgrelid::regclass::text||' '||tgname||' '||md5(pg_get_triggerdef(oid)) from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'public.%'
    union all select 'con '||conrelid::regclass::text||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint where connamespace = 'public'::regnamespace
    union all select 'fn '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')
    union all select 'grant '||grantee||' '||privilege_type from information_schema.role_table_grants where table_name = 'maintenance_board'
    order by 1;"
}

check '! ls supabase/migrations | grep -qi rollback' "no rollback script is inside supabase/migrations/"
check '[[ "$(has_m18)" == "1" ]]' "Migration 18 is applied before the test"
BEFORE_SCHEMA="$(fingerprint)"

# --- Refusal ----------------------------------------------------------------
if psql_run < "$ROLLBACK" > "$OUT" 2>&1; then not_ok "refuses to run without confirmation"; else
  check 'grep -q "Rollback not confirmed" "$OUT"' "refuses to run without confirmation"; fi
check '[[ "$(has_m18)" == "1" ]]' "nothing changed after the refusal"

# --- The reported bug, saved as in the app ------------------------------------
query "insert into auth.users (id, email, email_confirmed_at) values ('$USER_ID', 'rollback18-test@example.com', now());" > /dev/null
SLED="$(as_owner "select public.create_sled('Polaris', 'RMK', 2024, 0, 0);" | uuid_of)"
as_owner "with t as (insert into public.maintenance_tasks (name) select unnest(array['A', 'B', 'Oil', 'Monthly', 'Every 15']) returning id, name)
  insert into public.maintenance_plans (sled_id, task_id, tracks, inspect_each_reading, inspect_baseline_on, inspect_baseline_kind)
  select '$SLED', id, 'inspection', true, current_date, 'tracking' from t where name in ('A', 'B');" > /dev/null
as_owner "insert into public.maintenance_plans (sled_id, task_id, interval_mi, last_done_on, last_done_mi)
  select '$SLED', id, 100, current_date, 0 from public.maintenance_tasks where name = 'Oil';
  insert into public.maintenance_plans (sled_id, task_id, tracks, inspect_interval_days, inspect_baseline_on, inspect_baseline_kind)
  select '$SLED', id, 'inspection', 30, current_date, 'tracking' from public.maintenance_tasks where name = 'Monthly';
  insert into public.maintenance_plans (sled_id, task_id, tracks, inspect_interval_mi, inspect_baseline_on, inspect_baseline_mi, inspect_baseline_kind)
  select '$SLED', id, 'inspection', 15, current_date, 0, 'tracking' from public.maintenance_tasks where name = 'Every 15';" > /dev/null
as_owner "insert into public.sled_readings (sled_id, read_on, odometer_mi) values ('$SLED', current_date, 10);" > /dev/null
for task in A B; do
  as_owner "select public.save_maintenance_inspection(gen_random_uuid(), '$SLED', current_date,
    jsonb_build_array(jsonb_build_object('task_id', (select id from public.maintenance_tasks where name = '$task'), 'outcome', 'good')),
    jsonb_build_object('odometer_mi', 10));" > /dev/null
done
check '[[ "$(statuses)" == "A=good B=good" ]]' "Migration 18: A and B both checked at the same 10 mi stay checked"
OTHERS_BEFORE="$(others)"
DATA_BEFORE="$(data)"

# --- Rollback ---------------------------------------------------------------
if rollback; then
  check 'grep -q "Rollback complete" "$OUT"' "rollback completes"
else
  not_ok "rollback completes"; cat "$OUT"
fi
check '[[ "$(has_m18)" == "0" ]]' "the board is Migration 14's again"
check '[[ "$(statuses)" == "A=due B=good" ]]' "Migration 14's rule is back exactly (A due again: the reported bug)"
check '[[ "$(others)" == "$OTHERS_BEFORE" ]]' "every other schedule's board row is identical (mileage, days, every 15 mi)"
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "no data changed (readings, records, plans)"
check '[[ -z "$(query "select 1 from supabase_migrations.schema_migrations where version = '\''20261203090000'\''")" ]]' \
  "the Migration 18 history entry is removed"
check '[[ "$(fingerprint)" == "$BEFORE_SCHEMA" ]]' "every column, policy, trigger, function and grant is exactly as before"
FIRST="$(fingerprint)"

# --- Re-apply, then roll back again ----------------------------------------
if reapply; then check '[[ "$(has_m18)" == "1" ]]' "Migration 18 re-applies cleanly"; else not_ok "Migration 18 re-applies cleanly"; cat "$OUT"; fi
check '[[ "$(statuses)" == "A=good B=good" ]]' "re-applied: existing snowmobiles are corrected at once (A checked again, nothing re-entered)"
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "re-applying changes no data"
if rollback; then
  check '[[ "$(fingerprint)" == "$FIRST" ]]' "a second rollback leaves exactly the same Migration 17 state"
else
  not_ok "a second rollback leaves exactly the same Migration 17 state"; cat "$OUT"
fi
query "delete from public.sleds where id = '$SLED'; delete from public.maintenance_tasks where created_by = '$USER_ID'; delete from auth.users;" > /dev/null

rm -f "$OUT"
if [[ $failures -eq 0 ]]; then
  echo "All Migration 18 rollback checks passed."
else
  echo "$failures Migration 18 rollback check(s) failed."
  exit 1
fi
