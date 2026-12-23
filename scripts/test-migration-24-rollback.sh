#!/usr/bin/env bash
# Tests supabase/rollback/20261230090000_rollback.sql (Migration 24, Master
# Maintenance Templates) against a THROWAWAY database that has Migrations 1-24
# applied. It deletes every user in that database, so it must never point at
# the live project.
#
# Builds library tasks with defaults, a user package and a board item linked
# to the Library, then checks that the rollback refuses without confirmation
# and while defaults exist; that with both confirmations it removes exactly
# Migration 24's objects, keeps every task, package, package setting and board
# item (only the Library link goes), and restores the package-name rule and
# Migration 19's settings trigger. Then it checks that re-applying the
# migration to existing data only adds one Library per owner holding their
# active library tasks (nothing existing changes), and that a second rollback
# leaves exactly the same Migration 23 state. It leaves the database at the
# Migration 23 state, so the Migration 23 rollback test can run afterwards.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-24-rollback.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

ROLLBACK=supabase/rollback/20261230090000_rollback.sql
MIGRATION=supabase/migrations/20261230090000_library_task_defaults.sql
CONFIRM="set sledwerx.confirm_rollback = '20261230090000';"
DISCARD="set sledwerx.rollback_discard_library_defaults = 'yes';"
OWNER=99999999-9999-9999-9999-999999999924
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
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('20261230090000', 'library_task_defaults');";
    echo "commit;"; } | psql_run > "$OUT" 2>&1
}
as_owner() { query "begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$OWNER\",\"role\":\"authenticated\"}'; $1 commit;"; }
has_m24() { [[ -n "$(query "select 1 from information_schema.columns where table_schema = 'public' and table_name = 'maintenance_packages' and column_name = 'is_library'")" ]] && echo 1 || echo 0; }

# Everything except Migration 24's own objects (and the two it replaces).
fingerprint() {
  query "
    select 'col '||table_name||'.'||column_name||' '||data_type||' '||is_nullable||' '||coalesce(column_default,'') from information_schema.columns
      where table_schema in ('public', 'private') and not (table_name = 'maintenance_packages' and column_name = 'is_library')
    union all select 'pol '||tablename||' '||policyname||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies
      where schemaname in ('public','storage')
    union all select 'trg '||tgrelid::regclass::text||' '||tgname||' '||md5(pg_get_triggerdef(oid)) from pg_trigger
      where not tgisinternal and tgrelid::regclass::text like 'public.%' and tgname not like 'library\_%'
    union all select 'con '||conrelid::regclass::text||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint
      where connamespace = 'public'::regnamespace
    union all select 'idx '||indexrelid::regclass::text||' '||md5(pg_get_indexdef(indexrelid)) from pg_index
      where indrelid::regclass::text like 'public.%'
        and indexrelid::regclass::text not in ('maintenance_packages_library_uniq', 'maintenance_packages_name_uniq')
    union all select 'fn '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid))||' '||coalesce(p.proacl::text,'')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public','private')
        and p.proname not in ('library_package_id', 'link_board_item_to_library', 'copy_package_to_library', 'library_package_for',
                              'tg_tasks_library', 'tg_library_items_guard', 'tg_library_inherit', 'tg_library_package_guard',
                              'tg_package_tasks_settings')
    union all select 'reg '||table_name||' '||sort_order||' '||expiry||' '||result_key from private.cleanup_record_tables
    union all select 'grant '||grantee||' '||table_name||' '||privilege_type from information_schema.role_table_grants
      where table_schema in ('public', 'private')
    order by 1;"
}
# The user's own data that the migration must never change.
user_data() {
  query "
    select 'task '||id||' '||name||' '||coalesce(deleted_at::text,'')||' '||version from public.maintenance_tasks
    union all select 'pkg '||id||' '||name||' '||version from public.maintenance_packages where name <> 'Library'
    union all select 'item '||pt.id||' '||md5(private.package_template(to_jsonb(pt))::text)||' '||pt.version||' '||pt.position
      from public.maintenance_package_tasks pt join public.maintenance_packages k on k.id = pt.package_id and k.name <> 'Library'
    union all select 'plan '||id||' '||md5(private.package_template(to_jsonb(p))::text)||' '||coalesce(last_done_mi::text,'')||' '||coalesce(last_done_on::text,'')
      from public.maintenance_plans p
    order by 1;"
}

check '! ls supabase/migrations | grep -qi rollback' "no rollback script is inside supabase/migrations/"
check '[[ "$(has_m24)" == "1" ]]' "Migration 24 is applied before the test"
# Start from an empty throwaway database (earlier CI steps leave their own users behind).
query "delete from auth.users;" > /dev/null
BEFORE="$(fingerprint)"

# --- Library tasks with a default, a user package, a board item linked to the Library
query "insert into auth.users (id, email, email_confirmed_at) values ('$OWNER', 'rollback24@example.com', now());" > /dev/null
as_owner "select public.create_sled('Polaris', 'RMK', 2024, 1000, 50, null, null, current_date - 30);
  insert into public.maintenance_tasks (name) values ('Belt'), ('Chaincase oil'), ('Spark plugs'), ('Old task');
  update public.maintenance_tasks set deleted_at = now() where name = 'Old task';
  insert into public.maintenance_tasks (sled_id, name) select id, 'Studs' from public.sleds;
  update public.maintenance_package_tasks set interval_mi = 1000
    where package_id = public.library_package_id() and task_id = (select id from public.maintenance_tasks where name = 'Chaincase oil');
  insert into public.maintenance_packages (name) values ('Pre-season');
  insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position, interval_days)
    select k.id, '$OWNER', t.id, 0, 365 from public.maintenance_packages k, public.maintenance_tasks t
    where k.name = 'Pre-season' and t.name = 'Belt';
  insert into public.maintenance_plans (sled_id, task_id, interval_mi, last_done_mi, last_done_on, replace_baseline_kind)
    select s.id, t.id, 1000, 900, current_date - 5, 'known' from public.sleds s, public.maintenance_tasks t where t.name = 'Chaincase oil';
  select public.link_board_item_to_library(id) from public.maintenance_plans;" > /dev/null
check '[[ "$(query "select count(*) from public.maintenance_plans where source_package_id is not null")" == "1" ]]' "a board item is linked to the Library"
DATA="$(user_data)"

if psql_run < "$ROLLBACK" > "$OUT" 2>&1; then not_ok "refuses to run without confirmation"; else
  check 'grep -q "Rollback not confirmed" "$OUT"' "refuses to run without confirmation"; fi
if rollback; then not_ok "refuses while tasks have defaults"; else
  check 'grep -q "Data would be lost: 1 task default(s)" "$OUT"' "refuses while tasks have defaults"; fi
check '[[ "$(has_m24)" == "1" && "$(query "select count(*) from public.maintenance_packages where is_library")" == "1" ]]' \
  "nothing changed after the refusals"

if rollback "$DISCARD"; then
  check 'grep -q "Rollback complete" "$OUT"' "rollback completes when defaults are explicitly discarded"
else
  not_ok "rollback completes when defaults are explicitly discarded"; cat "$OUT"
fi
check '[[ "$(has_m24)" == "0" ]]' "the is_library column is removed"
check '[[ "$(query "select count(*) from public.maintenance_packages")" == "1" ]]' "the Library is removed and the user package is kept"
check '[[ "$(user_data)" == "$DATA" ]]' "every task, package, package setting and board item (settings, starting point) is kept"
check '[[ "$(query "select count(*) from public.maintenance_plans where source_package_id is null and source_settings is null")" == "1" ]]' \
  "the board item's Library link is cleared"
check '[[ "$(query "select pg_get_indexdef('\''public.maintenance_packages_name_uniq'\''::regclass) like '\''%WHERE (deleted_at IS NULL)'\''")" == "t" ]]' \
  "the package-name rule is restored"
check '[[ "$(query "select pg_get_functiondef('\''private.tg_package_tasks_settings()'\''::regprocedure) like '\''%>= 200 then%'\''")" == "t" ]]' \
  "Migration 19's settings trigger is restored"
check '[[ -z "$(query "select 1 from supabase_migrations.schema_migrations where version = '\''20261230090000'\''")" ]]' \
  "the Migration 24 history entry is removed"
check '[[ "$(fingerprint)" == "$BEFORE" ]]' "every other column, constraint, index, trigger, policy, function and grant is unchanged"
check '[[ "$(query "select cardinality(private.cleanup_registry_problems())")" == "0" ]]' "the cleanup registry has no problems"
FIRST="$(fingerprint)"
FIRST_IDX="$(query "select md5(pg_get_indexdef('public.maintenance_packages_name_uniq'::regclass)) || md5(pg_get_functiondef('private.tg_package_tasks_settings()'::regprocedure))")"

# --- Re-apply to existing data: adds one Library per owner, changes nothing else
DATA="$(user_data)"
if reapply; then check '[[ "$(has_m24)" == "1" ]]' "Migration 24 re-applies cleanly to existing data"; else not_ok "Migration 24 re-applies cleanly to existing data"; cat "$OUT"; fi
check '[[ "$(query "select string_agg(t.name, '\'','\'' order by pt.position) from public.maintenance_package_tasks pt join public.maintenance_packages k on k.id = pt.package_id and k.is_library join public.maintenance_tasks t on t.id = pt.task_id")" == "Belt,Chaincase oil,Spark plugs" ]]' \
  "the owner's Library holds their active library tasks in name order (not deleted or snowmobile-only tasks)"
check '[[ "$(query "select count(*) from public.maintenance_package_tasks pt join public.maintenance_packages k on k.id = pt.package_id and k.is_library where pt.interval_mi is not null or pt.tracks <> '\''replacement'\''")" == "0" ]]' \
  "existing tasks start with no defaults"
check '[[ "$(user_data)" == "$DATA" ]]' "no existing task, package, package item or board item is changed"

if rollback; then
  check '[[ "$(fingerprint)" == "$FIRST" ]]' "a second rollback (nothing to discard) leaves exactly the same Migration 23 state"
  check '[[ "$(query "select md5(pg_get_indexdef('\''public.maintenance_packages_name_uniq'\''::regclass)) || md5(pg_get_functiondef('\''private.tg_package_tasks_settings()'\''::regprocedure))")" == "$FIRST_IDX" ]]' \
    "and the same package-name rule and settings trigger"
else
  not_ok "a second rollback (nothing to discard) leaves exactly the same Migration 23 state"; cat "$OUT"
fi
query "delete from auth.users;" > /dev/null

rm -f "$OUT"
if [[ $failures -eq 0 ]]; then
  echo "All Migration 24 rollback checks passed."
else
  echo "$failures Migration 24 rollback check(s) failed."
  exit 1
fi
