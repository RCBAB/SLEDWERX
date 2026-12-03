#!/usr/bin/env bash
# Concurrency tests for Migration 19 (maintenance package templates) against a
# THROWAWAY database with Migrations 1-19 applied. It creates its own owner
# (and deletes it at the end), so it must never point at the live project.
#
# Each case runs two real sessions at once. Session B makes its change and
# then waits, uncommitted, behind a gate (an advisory lock held by a third
# session); session A then starts. Once A is either finished or waiting for a
# lock, the gate opens, B commits, and the outcome is checked:
#
#   1. Two tasks added at once to a package with 199: one is refused (200).
#   2. A deleted task restored while another is added (199): one is refused.
#   3. A package task edited while a preview of it is applied: the apply waits
#      for the edit and is refused as stale (nothing is added).
#   4. The same package task edited while a synchronization of it runs: the
#      sync waits and is refused as stale (the board item is unchanged).
#   5. The same task applied to the same snowmobile from two devices: one is
#      added, the other refused as stale (no duplicate).
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-19-concurrency.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

OWNER=99999999-9999-9999-9999-999999999920
GATE_KEY=919020
WORK="$(mktemp -d)"
failures=0

psql_run() { $PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }
query() { psql_run -tA <<<"$1"; }
ok() { echo "ok - $1"; }
not_ok() { echo "not ok - $1"; failures=$((failures + 1)); }
check() { if eval "$1"; then ok "$2"; else not_ok "$2"; fi; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
owner_sql() { echo "set application_name = '$1'; begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$OWNER\",\"role\":\"authenticated\"}';"; }
as_owner() { query "$(owner_sql m19_setup) $1 commit;"; }

# Wait (up to 20 s) until a condition on pg_stat_activity / pg_locks is true.
wait_for() {
  local i
  for i in $(seq 1 200); do
    [[ "$(query "select ($1)::text")" == "true" ]] && return 0
    sleep 0.1
  done
  echo "timed out waiting for: $1" >&2
  return 1
}
waiting_on_advisory() { echo "exists (select 1 from pg_stat_activity a join pg_locks l on l.pid = a.pid where a.application_name = '$1' and l.locktype = 'advisory' and not l.granted)"; }
blocked_on_lock() { echo "exists (select 1 from pg_stat_activity where application_name = '$1' and state = 'active' and wait_event_type = 'Lock')"; }

# Wait (up to 20 s) until session A is waiting for a lock, or has finished.
wait_blocked_or_done() {
  local pid="$1" i
  for i in $(seq 1 200); do
    if ! kill -0 "$pid" 2>/dev/null; then return 0; fi
    [[ "$(query "select ($(blocked_on_lock m19_a))::text")" == "true" ]] && return 0
    sleep 0.1
  done
  echo "timed out waiting for session A" >&2
  return 1
}

# Run one case: B's SQL (before the gate), then A's SQL; results in $WORK/b, $WORK/a.
race() {
  local b_sql="$1" a_sql="$2"
  # The gate: a session holding the advisory lock until it is terminated.
  { echo "set application_name = 'm19_gate'; select pg_advisory_lock($GATE_KEY); select pg_sleep(60);"; } | $PSQL -X -q > /dev/null 2>&1 &
  local gate=$!
  wait_for "exists (select 1 from pg_stat_activity a join pg_locks l on l.pid = a.pid where a.application_name = 'm19_gate' and l.locktype = 'advisory' and l.granted)"
  { owner_sql m19_b; echo "$b_sql"; echo "select pg_advisory_xact_lock($GATE_KEY); commit;"; } | $PSQL -X -q -v ON_ERROR_STOP=1 > "$WORK/b" 2>&1 &
  local b=$!
  wait_for "$(waiting_on_advisory m19_b)"
  { owner_sql m19_a; echo "$a_sql"; echo "commit;"; } | $PSQL -X -q -v ON_ERROR_STOP=1 > "$WORK/a" 2>&1 &
  local a=$!
  wait_blocked_or_done "$a"
  A_WAITED="$(query "select ($(blocked_on_lock m19_a))::text")"
  query "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'm19_gate';" > /dev/null
  wait "$b" || true
  wait "$a" || true
  wait "$gate" 2>/dev/null || true
}
refused_with() { grep -q "$2" "$WORK/$1"; }
succeeded() { ! grep -q "ERROR" "$WORK/$1"; }
active_items() { query "select count(*) from public.maintenance_package_tasks where package_id = '$PKG' and deleted_at is null"; }
task_id() { query "select id from public.maintenance_tasks where owner_id = '$OWNER' and name = '$1'"; }

# --- Setup: a package with 199 tasks (one more deleted), a snowmobile ---------
query "delete from auth.users where id = '$OWNER';" > /dev/null
query "insert into auth.users (id, email, email_confirmed_at) values ('$OWNER', 'concurrency19-packages@example.com', now());" > /dev/null
SLED="$(as_owner "select public.create_sled('Ski-Doo', 'Summit', 2025, 0, 0);" | uuid_of)"
PKG="$(as_owner "insert into public.maintenance_packages (name) values ('Big package') returning id;" | uuid_of)"
as_owner "insert into public.maintenance_tasks (name) select 'T' || lpad(g::text, 3, '0') from generate_series(1, 203) g;
  insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position)
  select '$PKG', '$OWNER', id, row_number() over (order by name) from public.maintenance_tasks
  where owner_id = '$OWNER' and name <= 'T200';
  update public.maintenance_package_tasks set deleted_at = now() where package_id = '$PKG'
    and task_id = (select id from public.maintenance_tasks where owner_id = '$OWNER' and name = 'T200');
  update public.maintenance_package_tasks set interval_mi = 1000 where package_id = '$PKG' and deleted_at is null;" > /dev/null
check '[[ "$(active_items)" == "199" ]]' "setup: the package has 199 active tasks and one in Recently Deleted"

INSERT_SQL() { echo "insert into public.maintenance_package_tasks (package_id, owner_id, task_id, position) values ('$PKG', '$OWNER', '$(task_id "$1")', 500);"; }
RESTORE_SQL="update public.maintenance_package_tasks set deleted_at = null where package_id = '$PKG' and task_id = '$(task_id T200)';"

# --- 1. Two adds at once at 199 ---------------------------------------------
race "$(INSERT_SQL T201)" "$(INSERT_SQL T202)"
check '[[ "$(active_items)" == "200" ]]' "two tasks added at once to a package with 199: it ends with 200, never 201"
check 'succeeded b && refused_with a "A package can hold up to 200 tasks."' "the add that commits first wins; the other waits for it and is refused"
check '[[ "$A_WAITED" == "true" ]]' "the second add waited for the first (the package is locked while its tasks are counted)"

# Back to 199: delete T201.
as_owner "update public.maintenance_package_tasks set deleted_at = now() where package_id = '$PKG' and task_id = '$(task_id T201)';" > /dev/null

# --- 2. A restore and an add at once at 199 -----------------------------------
race "$RESTORE_SQL" "$(INSERT_SQL T203)"
check '[[ "$(active_items)" == "200" ]]' "a restore and an add at once at 199: it ends with 200, never 201"
check '[[ "$A_WAITED" == "true" ]] && succeeded b && refused_with a "A package can hold up to 200 tasks."' "the restore wins; the add waits for it and is refused"

# --- 2b. Restoring at 200 is refused (not only adding) --------------------------
query "$(owner_sql m19_x) update public.maintenance_package_tasks set deleted_at = null where package_id = '$PKG' and task_id = '$(task_id T201)'; commit;" > "$WORK/x" 2>&1 || true
check 'refused_with x "A package can hold up to 200 tasks." && [[ "$(active_items)" == "200" ]]' "restoring a deleted task into a full package (200) is refused"

# --- 3. A package task edited while its preview is applied ----------------------
ITEM="$(query "select id from public.maintenance_package_tasks where package_id = '$PKG' and task_id = '$(task_id T001)'")"
ITEM_V="$(query "select version from public.maintenance_package_tasks where id = '$ITEM'")"
APPLY_SQL="select * from public.apply_maintenance_package('$PKG', jsonb_build_array(jsonb_build_object('sled_id', '$SLED', 'package_task_id', '$ITEM', 'item_version', $ITEM_V, 'action', 'add')));"
race "update public.maintenance_package_tasks set interval_mi = 2000, version = $ITEM_V where id = '$ITEM';" "$APPLY_SQL"
check '[[ "$A_WAITED" == "true" ]] && succeeded b && refused_with a "The board or the package changed since the preview"' "an apply racing a package task edit waits for it and is refused as stale"
check '[[ "$(query "select count(*) from public.maintenance_plans where sled_id = '\''$SLED'\'' and deleted_at is null")" == "0" ]]' "nothing was added to the board"

# --- 4. A package task edited while a synchronization of it runs -----------------
ITEM_V="$(query "select version from public.maintenance_package_tasks where id = '$ITEM'")"
as_owner "select public.apply_maintenance_package('$PKG', jsonb_build_array(jsonb_build_object('sled_id', '$SLED', 'package_task_id', '$ITEM', 'item_version', $ITEM_V, 'action', 'add')));" > /dev/null
as_owner "update public.maintenance_package_tasks set interval_mi = 3000, version = $ITEM_V where id = '$ITEM';" > /dev/null
ITEM_V="$(query "select version from public.maintenance_package_tasks where id = '$ITEM'")"
PLAN="$(query "select id from public.maintenance_plans where sled_id = '$SLED' and deleted_at is null")"
PLAN_V="$(query "select version from public.maintenance_plans where id = '$PLAN'")"
PLAN_BEFORE="$(query "select md5(to_jsonb(p)::text) from public.maintenance_plans p where id = '$PLAN'")"
SYNC_SQL="select * from public.sync_maintenance_package('$PKG', jsonb_build_array(jsonb_build_object('sled_id', '$SLED', 'plan_id', '$PLAN', 'plan_version', $PLAN_V, 'item_version', $ITEM_V, 'action', 'sync')));"
race "update public.maintenance_package_tasks set interval_mi = 4000, version = $ITEM_V where id = '$ITEM';" "$SYNC_SQL"
check '[[ "$A_WAITED" == "true" ]] && succeeded b && refused_with a "The board or the package changed since the preview"' "a sync racing a package task edit waits for it and is refused as stale"
check '[[ "$(query "select md5(to_jsonb(p)::text) from public.maintenance_plans p where id = '\''$PLAN'\''")" == "$PLAN_BEFORE" ]]' "the board item is unchanged (still 2000 mi, its previous link)"

# --- 5. The same task applied to the same snowmobile from two devices -----------
ITEM2="$(query "select id from public.maintenance_package_tasks where package_id = '$PKG' and task_id = '$(task_id T002)'")"
ITEM2_V="$(query "select version from public.maintenance_package_tasks where id = '$ITEM2'")"
APPLY2_SQL="select * from public.apply_maintenance_package('$PKG', jsonb_build_array(jsonb_build_object('sled_id', '$SLED', 'package_task_id', '$ITEM2', 'item_version', $ITEM2_V, 'action', 'add')));"
race "$APPLY2_SQL" "$APPLY2_SQL"
check '[[ "$A_WAITED" == "true" ]] && succeeded b && refused_with a "The board or the package changed since the preview"' "two devices applying the same task: one adds it, the other is refused as stale"
check '[[ "$(query "select count(*) from public.maintenance_plans where sled_id = '\''$SLED'\'' and task_id = '\''$(task_id T002)'\''")" == "1" ]]' "no duplicate board item"

# --- Clean up ---------------------------------------------------------------
query "delete from public.audit_log where actor_id = '$OWNER';
       delete from auth.users where id = '$OWNER';" > /dev/null 2>&1 || true
rm -rf "$WORK"

if (( failures > 0 )); then
  echo "$failures Migration 19 concurrency check(s) failed."
  exit 1
fi
echo "All Migration 19 concurrency checks passed."
