#!/usr/bin/env bash
# Concurrency tests for Migration 20 (Parts Inventory) against a THROWAWAY
# database with Migrations 1-20 applied. It creates its own owner (and deletes
# it at the end), so it must never point at the live project.
#
# Each case runs two real sessions at once (same gate pattern as the
# Migration 19 test): session B makes its change and waits, uncommitted;
# session A starts; once A is finished or waiting for a lock, B commits.
#
#   1. Two removals of 3 from the 4 on hand at one location: one is refused
#      (stock never goes below zero).
#   2. The same Add Stock request sent twice (same key): stock changes once.
#   3. The same service record completion sent twice (same key), deducting a
#      part: one record, one deduction.
#   4. Two receipts of 3 for a shopping list item of 4: one is refused.
#   5. Stock added to a location while it is deleted: the delete waits and is
#      refused (the location holds stock).
#   6. A location deleted while stock is added to it: the addition waits and
#      is refused (location not found); no stock in a deleted location.
#   7. Stock transferred into a location while it is deleted: as in 5.
#   8. The same service record deleted twice at once, returning its parts:
#      returned once, both requests succeed.
#   9. The same service record restored twice at once, deducting again:
#      deducted once, both requests succeed.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-20-concurrency.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

OWNER=99999999-9999-9999-9999-999999999921
GATE_KEY=919021
WORK="$(mktemp -d)"
failures=0

psql_run() { $PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }
query() { psql_run -tA <<<"$1"; }
ok() { echo "ok - $1"; }
not_ok() { echo "not ok - $1"; failures=$((failures + 1)); }
check() { if eval "$1"; then ok "$2"; else not_ok "$2"; fi; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
owner_sql() { echo "set application_name = '$1'; begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$OWNER\",\"role\":\"authenticated\"}';"; }
as_owner() { query "$(owner_sql m20_setup) $1 commit;"; }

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
    [[ "$(query "select ($(blocked_on_lock m20_a))::text")" == "true" ]] && return 0
    sleep 0.1
  done
  echo "timed out waiting for session A" >&2
  return 1
}

# Run one case: B's SQL (before the gate), then A's SQL; results in $WORK/b, $WORK/a.
race() {
  local b_sql="$1" a_sql="$2"
  # The gate: a session holding the advisory lock until it is terminated.
  { echo "set application_name = 'm20_gate'; select pg_advisory_lock($GATE_KEY); select pg_sleep(60);"; } | $PSQL -X -q > /dev/null 2>&1 &
  local gate=$!
  wait_for "exists (select 1 from pg_stat_activity a join pg_locks l on l.pid = a.pid where a.application_name = 'm20_gate' and l.locktype = 'advisory' and l.granted)"
  { owner_sql m20_b; echo "$b_sql"; echo "select pg_advisory_xact_lock($GATE_KEY); commit;"; } | $PSQL -X -q -v ON_ERROR_STOP=1 > "$WORK/b" 2>&1 &
  local b=$!
  wait_for "$(waiting_on_advisory m20_b)"
  { owner_sql m20_a; echo "$a_sql"; echo "commit;"; } | $PSQL -X -q -v ON_ERROR_STOP=1 > "$WORK/a" 2>&1 &
  local a=$!
  wait_blocked_or_done "$a"
  A_WAITED="$(query "select ($(blocked_on_lock m20_a))::text")"
  query "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'm20_gate';" > /dev/null
  wait "$b" || true
  wait "$a" || true
  wait "$gate" 2>/dev/null || true
}
refused_with() { grep -q "$2" "$WORK/$1"; }
succeeded() { ! grep -q "ERROR" "$WORK/$1"; }
stock() { query "select coalesce(sum(quantity), 0) from public.part_stock where part_id = '$1'"; }
history_balance() { query "select coalesce(sum(case when kind in ('add','receive','return') then quantity when kind in ('remove','install') then -quantity else 0 end), 0) from public.part_transactions where part_id = '$1'"; }

# --- Setup: a snowmobile, a location, a part with 4 on hand ------------------
query "delete from public.audit_log where actor_id = '$OWNER'; delete from auth.users where id = '$OWNER';" > /dev/null
query "insert into auth.users (id, email, email_confirmed_at) values ('$OWNER', 'concurrency20-inventory@example.com', now());" > /dev/null
SLED="$(as_owner "select public.create_sled('Polaris', 'RMK', 2025, 0, 0);" | uuid_of)"
LOC="$(as_owner "insert into public.part_locations (name) values ('Shelf') returning id;" | uuid_of)"
PART="$(as_owner "select public.save_part(gen_random_uuid(), '{\"name\": \"Drive belt\"}', null, null, null, '[{\"location_id\": \"$LOC\", \"quantity\": 4}]') ->> 'part_id';" | uuid_of)"
check '[[ "$(stock "$PART")" == "4.00" ]]' "setup: 4 on hand"

# --- 1. Two removals of 3 at once ---------------------------------------------
REMOVE_SQL="select public.adjust_part_stock(gen_random_uuid(), '$PART', 'remove', 3, '$LOC', 'sold');"
race "$REMOVE_SQL" "$REMOVE_SQL"
check '[[ "$(stock "$PART")" == "1.00" ]]' "two removals of 3 from 4 at once: 1 left, never below zero"
check '[[ "$A_WAITED" == "true" ]] && succeeded b && refused_with a "Not enough stock: 1 on hand at Shelf."' "the second removal waits for the first and is refused"

# --- 2. The same Add Stock request twice --------------------------------------
KEY="$(query "select gen_random_uuid()")"
ADD_SQL="select public.adjust_part_stock('$KEY', '$PART', 'add', 5, '$LOC', 'purchased');"
race "$ADD_SQL" "$ADD_SQL"
check '[[ "$(stock "$PART")" == "6.00" ]]' "the same Add Stock sent twice adds once"
check '[[ "$A_WAITED" == "true" ]] && succeeded a && succeeded b && grep -q "\"duplicate\": true" "$WORK/a"' "the retry waits and is recognized as a duplicate"

# --- 3. The same service record completion twice, deducting --------------------
KEY="$(query "select gen_random_uuid()")"
SAVE_SQL="select public.save_maintenance_entry('$KEY', '$SLED', current_date, 'Belt change', p_parts => '[{\"name\": \"Drive belt\", \"quantity\": 2, \"part_id\": \"$PART\", \"location_id\": \"$LOC\", \"deduct\": true}]');"
race "$SAVE_SQL" "$SAVE_SQL"
check '[[ "$(query "select count(*) from public.maintenance_entries where client_request_id = '\''$KEY'\''")" == "1" ]]' "the same completion sent twice saves one service record"
check '[[ "$(stock "$PART")" == "4.00" ]]' "and deducts once"
check 'succeeded a && succeeded b && grep -q "\"duplicate\": true" "$WORK/a"' "the retry is recognized as a duplicate"

# --- 4. Two receipts of 3 for an item of 4 -------------------------------------
ITEM="$(as_owner "insert into public.shopping_items (part_id, name, quantity, status) values ('$PART', 'Drive belt', 4, 'ordered') returning id;" | uuid_of)"
ITEM_V="$(query "select version from public.shopping_items where id = '$ITEM'")"
RECEIVE_SQL="select public.receive_shopping_item(gen_random_uuid(), '$ITEM', $ITEM_V, 3, 'stock', null, '$LOC');"
race "$RECEIVE_SQL" "$RECEIVE_SQL"
check '[[ "$(query "select quantity_received from public.shopping_items where id = '\''$ITEM'\''")" == "3.00" ]]' "two receipts of 3 for an item of 4: only one is received"
check '[[ "$A_WAITED" == "true" ]] && succeeded b && refused_with a "ERROR"' "the second waits for the first and is refused"
check '[[ "$(stock "$PART")" == "7.00" ]]' "stock received once"
check '[[ "$(stock "$PART")" == "$(history_balance "$PART")" ]]' "stock equals its history after every race"

in_deleted_location() { query "select count(*) from public.part_stock s join public.part_locations l on l.id = s.location_id where l.deleted_at is not null and l.owner_id = '$OWNER'"; }
loc_deleted() { query "select (deleted_at is not null)::text from public.part_locations where id = '$1'"; }

# --- 5. Stock added to a location while it is deleted --------------------------
LOC2="$(as_owner "insert into public.part_locations (name) values ('Bin 2') returning id;" | uuid_of)"
race "select public.adjust_part_stock(gen_random_uuid(), '$PART', 'add', 1, '$LOC2', 'purchased');" \
     "update public.part_locations set deleted_at = now() where id = '$LOC2';"
check '[[ "$A_WAITED" == "true" ]] && succeeded b && refused_with a "This location still holds stock"' "a delete racing a stock addition waits for it and is refused"
check '[[ "$(loc_deleted "$LOC2")" == "false" && "$(in_deleted_location)" == "0" ]]' "the location stays, with its stock"

# --- 6. A location deleted while stock is added to it ----------------------------
LOC3="$(as_owner "insert into public.part_locations (name) values ('Bin 3') returning id;" | uuid_of)"
BEFORE6="$(stock "$PART")"
race "update public.part_locations set deleted_at = now() where id = '$LOC3';" \
     "select public.adjust_part_stock(gen_random_uuid(), '$PART', 'add', 1, '$LOC3', 'purchased');"
check '[[ "$A_WAITED" == "true" ]] && succeeded b && refused_with a "Storage location not found."' "a stock addition racing a delete waits for it and is refused"
check '[[ "$(loc_deleted "$LOC3")" == "true" && "$(in_deleted_location)" == "0" && "$(stock "$PART")" == "$BEFORE6" ]]' "no stock is put in the deleted location"

# --- 7. Stock transferred into a location while it is deleted --------------------
LOC4="$(as_owner "insert into public.part_locations (name) values ('Bin 4') returning id;" | uuid_of)"
race "select public.transfer_part_stock(gen_random_uuid(), '$PART', 1, '$LOC', '$LOC4');" \
     "update public.part_locations set deleted_at = now() where id = '$LOC4';"
check '[[ "$A_WAITED" == "true" ]] && succeeded b && refused_with a "This location still holds stock"' "a delete racing a transfer into the location waits and is refused"
check '[[ "$(in_deleted_location)" == "0" ]]' "no stock is in a deleted location"

# --- 8. The same service record deleted twice at once, returning parts ----------
ENTRY="$(as_owner "select public.save_maintenance_entry(gen_random_uuid(), '$SLED', current_date, 'Belt again', p_parts => '[{\"name\": \"Drive belt\", \"quantity\": 2, \"part_id\": \"$PART\", \"location_id\": \"$LOC\", \"deduct\": true}]') ->> 'entry_id';" | uuid_of)"
BEFORE8="$(stock "$PART")"
ENTRY_V="$(query "select version from public.maintenance_entries where id = '$ENTRY'")"
DELETE_SQL="select public.delete_service_record('$ENTRY', $ENTRY_V, true);"
race "$DELETE_SQL" "$DELETE_SQL"
check '[[ "$A_WAITED" == "true" ]] && succeeded a && succeeded b' "two deletes with return at once: the second waits, neither fails"
check '[[ "$(stock "$PART")" == "$(query "select $BEFORE8 + 2")" ]]' "the parts are returned once"
check 'grep -q "\"returned\": 0" "$WORK/a"' "the second request returns nothing"

# --- 9. The same service record restored twice at once, deducting again ---------
RESTORE_SQL="select public.restore_service_record('$ENTRY', true);"
race "$RESTORE_SQL" "$RESTORE_SQL"
check '[[ "$A_WAITED" == "true" ]] && succeeded a && succeeded b' "two restores with deduct again at once: the second waits, neither fails"
check '[[ "$(stock "$PART")" == "$BEFORE8" ]]' "the parts are deducted again once"
check 'grep -q "\"deducted\": 0" "$WORK/a"' "the second request deducts nothing"
check '[[ "$(stock "$PART")" == "$(history_balance "$PART")" ]]' "stock still equals its history"

# --- Clean up ---------------------------------------------------------------
query "delete from public.audit_log where actor_id = '$OWNER';
       delete from auth.users where id = '$OWNER';" > /dev/null 2>&1 || true
rm -rf "$WORK"

if (( failures > 0 )); then
  echo "$failures Migration 20 concurrency check(s) failed."
  exit 1
fi
echo "All Migration 20 concurrency checks passed."
