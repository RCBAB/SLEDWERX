#!/usr/bin/env bash
# Tests supabase/rollback/20261205090000_rollback.sql (Migration 19,
# maintenance package templates) against a THROWAWAY database that has
# Migrations 1-19 applied. It deletes every user in that database, so it must
# never point at the live project.
#
# It configures a package and applies it as the owner would, then checks that
# the rollback refuses without confirmation and while package settings or
# links exist; that with both confirmations it removes exactly Migration 19's
# objects, leaving every other column, constraint, trigger, policy, function
# and grant, and all data (board items created from the package, their
# starting points, service records, packages), unchanged; and that the
# migration re-applies and rolls back again to the same state. It leaves the
# database at the Migration 18 state, so the Migration 18 rollback test can run
# afterwards.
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

ROLLBACK=supabase/rollback/20261205090000_rollback.sql
MIGRATION=supabase/migrations/20261205090000_maintenance_package_templates.sql
CONFIRM="set sledwerx.confirm_rollback = '20261205090000';"
DISCARD="set sledwerx.rollback_discard_package_settings = 'yes';"
OWNER=99999999-9999-9999-9999-999999999919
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
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('20261205090000', 'maintenance_package_templates');";
    echo "commit;"; } | psql_run > "$OUT" 2>&1
}
as_owner() { query "begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$OWNER\",\"role\":\"authenticated\"}'; $1 commit;"; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
has_m19() { [[ -n "$(query "select 1 from information_schema.columns where table_schema = 'public' and table_name = 'maintenance_plans' and column_name = 'source_package_id'")" ]] && echo 1 || echo 0; }

# Migration 19's own objects, excluded from the "before" fingerprint so it can
# be compared with the state after the rollback.
M19_COLS="'source_package_id','source_package_task_id','source_settings','source_synced_at','settings_updated_at'"
M19_TEMPLATE="'tracks','interval_mi','interval_hours','interval_days','season_due_month','season_due_day','season_kind','replace_as_needed','inspect_interval_mi','inspect_interval_hours','inspect_interval_days','inspect_season_month','inspect_season_day','inspect_season_kind','inspect_each_reading'"
M19_FNS="'preview_package_application','apply_maintenance_package','preview_package_sync','sync_maintenance_package','duplicate_maintenance_package','copy_board_to_package','package_link_status','package_apply_choices','package_stale','package_preview','package_require_owner','package_require_sleds','package_template','tg_maintenance_plans_package_link_guard','tg_package_tasks_settings'"
fingerprint() {
  query "
    select 'col '||table_name||'.'||column_name||' '||data_type||' '||is_nullable||' '||coalesce(column_default,'') from information_schema.columns
      where table_schema in ('public', 'private')
        and not (table_name = 'maintenance_plans' and column_name in ($M19_COLS))
        and not (table_name = 'maintenance_package_tasks' and column_name in ($M19_COLS, $M19_TEMPLATE))
    union all select 'pol '||tablename||' '||policyname||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies where schemaname in ('public','storage')
    union all select 'trg '||tgrelid::regclass::text||' '||tgname||' '||md5(pg_get_triggerdef(oid)) from pg_trigger
      where not tgisinternal and tgrelid::regclass::text like 'public.%'
        and not (tgrelid = 'public.maintenance_plans'::regclass and tgname = 'package_link_guard')
        and not (tgrelid = 'public.maintenance_package_tasks'::regclass and tgname = 'settings')
    union all select 'con '||conrelid::regclass::text||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint
      where connamespace = 'public'::regnamespace
        and not (conrelid = 'public.maintenance_plans'::regclass and conname = 'maintenance_plans_source_check')
        and not (conrelid = 'public.maintenance_package_tasks'::regclass and conname like 'maintenance_package_tasks\_%\_check'
                 and conname not in ('maintenance_package_tasks_position_check'))
    union all select 'idx '||indexrelid::regclass::text||' '||md5(pg_get_indexdef(indexrelid)) from pg_index
      where indrelid::regclass::text like 'public.%' and indexrelid::regclass::text <> 'maintenance_plans_source_package_idx'
    union all select 'fn '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid))||' '||coalesce(p.proacl::text,'')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.proname not in ($M19_FNS)
    union all select 'reg '||table_name||' '||sort_order||' '||expiry||' '||result_key from private.cleanup_record_tables
    union all select 'grant '||grantee||' '||table_name||' '||privilege_type from information_schema.role_table_grants where table_schema in ('public', 'private')
    order by 1;"
}
# All data, without Migration 19's columns.
data() {
  query "select md5(concat_ws('|',
    (select string_agg((to_jsonb(x) - array[$M19_COLS])::text, ',' order by x.id) from public.maintenance_plans x),
    (select string_agg((to_jsonb(x) - array[$M19_COLS, $M19_TEMPLATE])::text, ',' order by x.id) from public.maintenance_package_tasks x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.maintenance_packages x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.maintenance_entries x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.sled_readings x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.audit_log x)));"
}
board() { query "select string_agg(task_name || '=' || coalesce(interval_mi::text, '-') || '/' || coalesce(due_mi::text, '-') || '/' || status, ' ' order by task_name) from public.maintenance_board where sled_id = '$SLED';"; }

check '! ls supabase/migrations | grep -qi rollback' "no rollback script is inside supabase/migrations/"
check '[[ "$(has_m19)" == "1" ]]' "Migration 19 is applied before the test"

# --- A configured package, applied as in the app ------------------------------
query "insert into auth.users (id, email, email_confirmed_at) values ('$OWNER', 'rollback19-packages@example.com', now());" > /dev/null
SLED="$(as_owner "select public.create_sled('Polaris', 'RMK', 2024, 100, 5);" | uuid_of)"
PKG="$(as_owner "insert into public.maintenance_packages (name) values ('Pre-season') returning id;" | uuid_of)"
as_owner "with t as (insert into public.maintenance_tasks (name) values ('Oil'), ('Belt'), ('Plugs') returning id, name)
  insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position)
  select '$PKG', '$OWNER', id, row_number() over (order by name) from t;
  update public.maintenance_package_tasks set interval_mi = 1000 where package_id = '$PKG';" > /dev/null
as_owner "select public.apply_maintenance_package('$PKG', (select jsonb_agg(jsonb_build_object('sled_id', sled_id, 'package_task_id', package_task_id,
  'item_version', item_version, 'action', 'add', 'start', jsonb_build_object('replace', jsonb_build_object('kind', 'tracking', 'on', current_date, 'mi', 100, 'hours', 5))))
  from public.preview_package_application('$PKG', array['$SLED'::uuid])));" > /dev/null
as_owner "select public.save_maintenance_entry(p_idempotency_key => gen_random_uuid(), p_sled_id => '$SLED', p_performed_on => current_date,
  p_title => 'Pre-season', p_reading => '{\"odometer_mi\": 150}'::jsonb,
  p_tasks => (select jsonb_agg(jsonb_build_object('task_id', id, 'task_name', name)) from public.maintenance_tasks where name in ('Oil', 'Belt') and owner_id = '$OWNER'));" > /dev/null
check '[[ "$(query "select count(*) from public.maintenance_plans where sled_id = '\''$SLED'\'' and source_package_id is not null")" == "3" ]]' \
  "Migration 19: three board items applied from the package"
BEFORE_SCHEMA="$(fingerprint)"
DATA_BEFORE="$(data)"
BOARD_BEFORE="$(board)"

# --- Refusals ---------------------------------------------------------------
if psql_run < "$ROLLBACK" > "$OUT" 2>&1; then not_ok "refuses to run without confirmation"; else
  check 'grep -q "Rollback not confirmed" "$OUT"' "refuses to run without confirmation"; fi
check '[[ "$(has_m19)" == "1" && "$(data)" == "$DATA_BEFORE" ]]' "nothing changed after the refusal"
# Expected counts come from the database: earlier CI steps (the smoke test)
# can leave their own package settings and links behind. This test adds 3 + 3.
ITEMS=$(query "select count(*) from public.maintenance_package_tasks where tracks <> 'replacement' or replace_as_needed or inspect_each_reading or num_nonnulls(interval_mi, interval_hours, interval_days, season_due_month, season_due_day, season_kind, inspect_interval_mi, inspect_interval_hours, inspect_interval_days, inspect_season_month, inspect_season_day, inspect_season_kind) > 0;")
LINKS=$(query "select count(*) from public.maintenance_plans where source_package_id is not null;")
if rollback; then not_ok "refuses while package settings or links exist"; else
  check '(( ITEMS >= 3 && LINKS >= 3 )) && grep -q "Package settings or links exist ($ITEMS package items with settings, $LINKS board items linked to a package)" "$OUT"' \
    "refuses while package settings or links exist, saying how many"; fi
check '[[ "$(has_m19)" == "1" && "$(data)" == "$DATA_BEFORE" ]]' "nothing changed after that refusal either"

# --- Rollback ---------------------------------------------------------------
if rollback "$DISCARD"; then
  check 'grep -q "Rollback complete" "$OUT"' "rollback completes when package settings are explicitly discarded"
else
  not_ok "rollback completes when package settings are explicitly discarded"; cat "$OUT"
fi
check '[[ "$(has_m19)" == "0" ]]' "the package link columns are removed"
check '[[ "$(query "select count(*) from information_schema.columns where table_schema = '\''public'\'' and table_name = '\''maintenance_package_tasks'\''")" == "12" ]]' \
  "package items are back to their 12 columns"
check '[[ -z "$(query "select 1 from supabase_migrations.schema_migrations where version = '\''20261205090000'\''")" ]]' \
  "the Migration 19 history entry is removed"
check '[[ "$(fingerprint)" == "$BEFORE_SCHEMA" ]]' "every other column, constraint, index, trigger, policy, function, grant and registry row is unchanged"
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "all data is unchanged (board items, starting points, packages, service records, readings, audit history)"
check '[[ "$(board)" == "$BOARD_BEFORE" ]]' "the board shows the same items, intervals and due statuses"
check '[[ "$(query "select cardinality(private.cleanup_registry_problems())")" == "0" ]]' "the cleanup registry has no problems"
check '[[ -n "$(as_owner "select public.save_maintenance_entry(p_idempotency_key => gen_random_uuid(), p_sled_id => '\''$SLED'\'', p_performed_on => current_date, p_title => '\''Plugs'\'', p_tasks => (select jsonb_agg(jsonb_build_object('\''task_id'\'', id, '\''task_name'\'', name)) from public.maintenance_tasks where name = '\''Plugs'\'' and owner_id = '\''$OWNER'\''));" | uuid_of)" ]]' \
  "Complete Package still saves service records"
FIRST="$(fingerprint)"

# --- Re-apply, then roll back again ----------------------------------------
if reapply; then check '[[ "$(has_m19)" == "1" ]]' "Migration 19 re-applies cleanly"; else not_ok "Migration 19 re-applies cleanly"; cat "$OUT"; fi
check '[[ "$(query "select count(*) from public.maintenance_package_tasks where package_id = '\''$PKG'\'' and tracks = '\''replacement'\'' and interval_mi is null")" == "3" ]]' \
  "re-applied: existing package items start unscheduled"
check '[[ "$(query "select count(*) from public.maintenance_plans where source_package_id is not null")" == "0" ]]' \
  "re-applied: existing board items have no package link"
if rollback; then
  check '[[ "$(fingerprint)" == "$FIRST" ]]' "a second rollback (nothing to discard) leaves exactly the same Migration 18 state"
else
  not_ok "a second rollback (nothing to discard) leaves exactly the same Migration 18 state"; cat "$OUT"
fi
query "delete from public.sleds where id = '$SLED'; delete from public.maintenance_packages where owner_id = '$OWNER';
  delete from public.maintenance_tasks where owner_id = '$OWNER'; delete from auth.users;" > /dev/null

rm -f "$OUT"
if [[ $failures -eq 0 ]]; then
  echo "All Migration 19 rollback checks passed."
else
  echo "$failures Migration 19 rollback check(s) failed."
  exit 1
fi
