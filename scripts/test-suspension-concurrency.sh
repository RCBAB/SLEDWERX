#!/usr/bin/env bash
# Migration 15: checks suspension setup management with two real database
# sessions (pgTAP runs in one session and cannot), as two devices would.
# Session A changes something and holds its transaction open; session B acts
# on the same snowmobile meanwhile, must wait for A, and must then see what A
# did (never the state it read before waiting).
#
#   1. A deletes a Trail; B tries to make that Trail active: refused, and the
#      active Trail is not a deleted one.
#   2. A deletes a Trail; B deletes the same Trail: B is told it is already
#      in Recently Deleted.
#   3. A discards the initial setup draft; B finalizes it: refused, and no
#      Trail is created.
#   4. A makes a Trail active; B deletes that Trail directly: refused (it is
#      now the active Trail).
#   5. A starts a new initial setup draft; B restores the old deleted setup:
#      refused (the draft belongs to a newer setup).
#
# Runs against a THROWAWAY database with Migration 15 applied; it creates and
# then removes its own test data.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-suspension-concurrency.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

USER_ID=99999999-9999-9999-9999-999999999815
OUT_A="$(mktemp)"
OUT_B="$(mktemp)"
failures=0

psql_run() { $PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }
query() { psql_run -tA <<<"$1"; }
ok() { echo "ok - $1"; }
not_ok() { echo "not ok - $1"; failures=$((failures + 1)); }
check() { if eval "$1"; then ok "$2"; else not_ok "$2"; fi; }
as_user="set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$USER_ID\",\"role\":\"authenticated\"}';"
# As the owner, in one committed transaction.
owner() { query "begin; $as_user $1; commit;" | grep -Ev '^(BEGIN|COMMIT|SET)?$' | tail -1; }
# Session A holds its transaction open for 3 seconds in the background.
session_a() {
  { echo "begin;"; echo "$as_user"; echo "$1;"; echo "select pg_sleep(3);"; echo "commit;"; } | $PSQL -X -q -tA > "$OUT_A" 2>&1 &
  A_PID=$!; sleep 1
}
# Session B runs while A holds its transaction; records how long it waited (seconds).
session_b() {
  local start end
  start=$(date +%s.%N)
  { echo "begin;"; echo "$as_user"; echo "$1;"; echo "commit;"; } | $PSQL -X -q -tA > "$OUT_B" 2>&1 || true
  end=$(date +%s.%N)
  wait "$A_PID" || true
  WAITED=$(awk -v s="$start" -v e="$end" 'BEGIN { printf "%.1f", e - s }')
}
waited() { awk -v w="$WAITED" 'BEGIN { exit !(w >= 1.0) }'; }
a_ok() { ! grep -q ERROR "$OUT_A"; }
version() { query "select version from public.suspension_revisions where id = '$1';"; }
active() { query "select active_revision_id from public.sled_suspension_state where sled_id = '$1';"; }

cleanup() {
  query "delete from public.sleds where owner_id = '$USER_ID';
         delete from auth.users where id = '$USER_ID';" > /dev/null 2>&1 || true
  rm -f "$OUT_A" "$OUT_B"
}
trap cleanup EXIT

# --- Fixtures: one snowmobile with Trails 1-5 (Trail 5 active) ----------------
query "insert into auth.users (id, email, email_confirmed_at) values ('$USER_ID', 'suspension-concurrency@example.com', now());" > /dev/null
SLED="$(owner "select public.create_sled('Polaris', 'Khaos', 2025, 500)")"
REAR="$(owner "insert into public.suspension_settings (sled_id, name, zone, unit) values ('$SLED', 'Spring', 'rear_rear_shock', 'in') returning id")"
T1="$(owner "select public.save_suspension_draft('$SLED', '{\"$REAR\": \"10\"}') ->> 'revision_id'")"
owner "select public.finalize_suspension_draft('$T1', $(version "$T1"), true)" > /dev/null
save() { owner "select public.save_suspension_configuration('$SLED', '$1', '{\"$REAR\": \"$2\"}', null, null, null, null, null, gen_random_uuid(), null) ->> 'revision_id'"; }
T2="$(save "$T1" 11)"; T3="$(save "$T2" 12)"; T4="$(save "$T3" 13)"; T5="$(save "$T4" 14)"
check '[[ "$(active "$SLED")" == "$T5" ]]' "fixtures: Trails 1-5, Trail 5 active"

# --- 1. Activate a Trail another device is deleting --------------------------
session_a "select public.delete_suspension_trail('$T2', $(version "$T2"))"
session_b "select public.activate_suspension_configuration('$T2', true)"
check 'a_ok' "1. A deletes Trail 2"
check 'waited' "1. B waits for A"
check 'grep -q "Configuration not found" "$OUT_B"' "1. B is refused: Trail 2 is now deleted"
check '[[ "$(active "$SLED")" == "$T5" ]]' "1. the active Trail is still Trail 5 (never a deleted Trail)"

# --- 2. Two devices delete the same Trail ------------------------------------
V3="$(version "$T3")"
session_a "select public.delete_suspension_trail('$T3', $V3)"
session_b "select public.delete_suspension_trail('$T3', $V3)"
check 'a_ok' "2. A deletes Trail 3"
check 'waited' "2. B waits for A"
check 'grep -q "already in Recently Deleted" "$OUT_B"' "2. B is told Trail 3 is already in Recently Deleted"

# --- 4. Delete directly a Trail another device is making active --------------
session_a "select public.activate_suspension_configuration('$T4', true)"
session_b "update public.suspension_revisions set deleted_at = now() where id = '$T4'"
check 'a_ok' "4. A makes Trail 4 active"
check 'waited' "4. B waits for A"
check 'grep -q "Make another Trail active before deleting this one" "$OUT_B"' "4. B is refused: Trail 4 is now the active Trail"
check '[[ "$(query "select deleted_at is null from public.suspension_revisions where id = '\''$T4'\''")" == "t" ]]' "4. Trail 4 is not deleted"

# --- 5. Restore the old setup while another device starts a new draft --------
owner "select public.delete_suspension_setup('$SLED', true)" > /dev/null
OLD_SETUP="$(query "select setup_id from public.suspension_revisions where id = '$T1';")"
session_a "select public.save_suspension_draft('$SLED', '{\"$REAR\": \"9\"}')"
session_b "update public.suspension_setups set deleted_at = null where id = '$OLD_SETUP'"
check 'a_ok' "5. A starts a new initial setup draft"
check 'waited' "5. B waits for A"
check 'grep -q "has a newer suspension setup" "$OUT_B"' "5. B is refused: the new draft belongs to a newer setup"
check '[[ "$(query "select deleted_at is not null from public.suspension_setups where id = '\''$OLD_SETUP'\''")" == "t" ]]' \
  "5. the old setup stays in Recently Deleted"

# --- 3. Finalize a draft another device is discarding ------------------------
DRAFT="$(query "select id from public.suspension_revisions where sled_id = '$SLED' and is_draft and deleted_at is null;")"
VD="$(version "$DRAFT")"
session_a "select public.delete_suspension_trail('$DRAFT', $VD)"
session_b "select public.finalize_suspension_draft('$DRAFT', $VD, true)"
check 'a_ok' "3. A discards the draft"
check 'waited' "3. B waits for A"
check 'grep -q "already finalized or discarded" "$OUT_B"' "3. B is refused: the draft was discarded"
check '[[ "$(query "select count(*) from public.suspension_revisions r join public.suspension_setups s on s.id = r.setup_id and s.deleted_at is null where r.sled_id = '\''$SLED'\'' and r.deleted_at is null")" == "0" ]]' \
  "3. no Trail was created"

if [[ $failures -eq 0 ]]; then
  echo "All suspension concurrency checks passed."
else
  echo "$failures suspension concurrency check(s) failed."
  exit 1
fi
