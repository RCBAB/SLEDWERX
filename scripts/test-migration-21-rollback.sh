#!/usr/bin/env bash
# Tests supabase/rollback/20261209090000_rollback.sql (Migration 21, Parts
# Inventory Stage 1 refinements) against a THROWAWAY database that has
# Migrations 1-21 applied. It deletes every user in that database, so it must
# never point at the live project.
#
# Builds a grouped part (New and Used records with stock) and a shopping item
# for a snowmobile, then checks that the rollback refuses without
# confirmation and while that data exists; that with both confirmations it
# removes exactly Migration 21's objects and leaves every other column,
# constraint, index, trigger, function and grant, and all part, stock, history
# and shopping list rows, unchanged; and that the migration re-applies and
# rolls back again to the same state. It leaves the database at the Migration
# 20 state, so the Migration 20 rollback test can run afterwards.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-21-rollback.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

ROLLBACK=supabase/rollback/20261209090000_rollback.sql
MIGRATION=supabase/migrations/20261209090000_parts_conditions_and_sled_orders.sql
CONFIRM="set sledwerx.confirm_rollback = '20261209090000';"
DISCARD="set sledwerx.rollback_discard_groups = 'yes';"
OWNER=99999999-9999-9999-9999-999999999921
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
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('20261209090000', 'parts_conditions_and_sled_orders');";
    echo "commit;"; } | psql_run > "$OUT" 2>&1
}
as_owner() { query "begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$OWNER\",\"role\":\"authenticated\"}'; $1 commit;"; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
has_m21() { [[ -n "$(query "select 1 from information_schema.columns where table_name = 'parts' and column_name = 'variant_of'")" ]] && echo 1 || echo 0; }

# Everything except Migration 21's own objects.
fingerprint() {
  query "
    select 'col '||table_name||'.'||column_name||' '||data_type||' '||is_nullable||' '||coalesce(column_default,'') from information_schema.columns
      where table_schema in ('public', 'private')
        and not (table_name = 'parts' and column_name = 'variant_of')
        and not (table_name = 'shopping_items' and column_name in ('sled_id', 'installed_on'))
    union all select 'pol '||tablename||' '||policyname||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies
      where schemaname in ('public','storage')
    union all select 'trg '||tgrelid::regclass::text||' '||tgname||' '||md5(pg_get_triggerdef(oid)) from pg_trigger
      where not tgisinternal and tgrelid::regclass::text like 'public.%' and tgname not in ('variants', 'links_sled')
    union all select 'con '||conrelid::regclass::text||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint
      where connamespace = 'public'::regnamespace
        and conname not in ('parts_variant_not_self', 'parts_variant_of_fkey', 'shopping_items_installed_when_received', 'shopping_items_sled_id_fkey')
    union all select 'idx '||indexrelid::regclass::text||' '||md5(pg_get_indexdef(indexrelid)) from pg_index
      where indrelid::regclass::text like 'public.%'
        and indexrelid::regclass::text not in ('parts_one_per_condition', 'parts_variant_of_idx', 'shopping_items_sled_idx')
    union all select 'fn '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid))||' '||coalesce(p.proacl::text,'')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public','private') and p.proname not in ('tg_parts_variant_check', 'tg_shopping_items_sled_check')
    union all select 'reg '||table_name||' '||sort_order||' '||expiry||' '||result_key from private.cleanup_record_tables
    union all select 'grant '||grantee||' '||table_name||' '||privilege_type from information_schema.role_table_grants
      where table_schema in ('public', 'private')
    order by 1;"
}
# Inventory and shopping list data without Migration 21's columns.
data() {
  query "select md5(concat_ws('|',
    (select string_agg((to_jsonb(x) - 'variant_of')::text, ',' order by x.id) from public.parts x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.part_stock x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.part_transactions x),
    (select string_agg((to_jsonb(x) - 'sled_id' - 'installed_on')::text, ',' order by x.id) from public.shopping_items x)));"
}

check '! ls supabase/migrations | grep -qi rollback' "no rollback script is inside supabase/migrations/"
check '[[ "$(has_m21)" == "1" ]]' "Migration 21 is applied before the test"
BEFORE_EMPTY="$(fingerprint)"

# --- A grouped part and a snowmobile order, as the app makes them ----------
query "insert into auth.users (id, email, email_confirmed_at) values ('$OWNER', 'rollback21@example.com', now());" > /dev/null
SLED="$(as_owner "select public.create_sled('Polaris', 'RMK', 2024, 100, 5);" | uuid_of)"
NEW="$(as_owner "select public.save_part(gen_random_uuid(), '{\"name\": \"Drive belt\", \"condition\": \"new\"}', '[{\"number\": \"3211180\", \"kind\": \"primary\"}]', null, null, '[{\"location_id\": null, \"quantity\": 2}]') ->> 'part_id';" | uuid_of)"
USED="$(as_owner "insert into public.parts (name, condition, variant_of) values ('Drive belt', 'used', '$NEW') returning id;" | uuid_of)"
as_owner "select public.adjust_part_stock(gen_random_uuid(), '$USED', 'add', 1, null, 'other', null, current_date);
  insert into public.shopping_items (name, quantity, sled_id) values ('Carbides', 2, '$SLED');" > /dev/null
check '[[ "$(query "select sum(quantity) from public.part_stock")" == "3.00" ]]' "two New and one Used belt in stock"
DATA_BEFORE="$(data)"

if psql_run < "$ROLLBACK" > "$OUT" 2>&1; then not_ok "refuses to run without confirmation"; else
  check 'grep -q "Rollback not confirmed" "$OUT"' "refuses to run without confirmation"; fi
if rollback; then not_ok "refuses while grouped parts or snowmobile orders exist"; else
  check 'grep -q "Data would be lost: 1 grouped condition record(s), 1 shopping item(s)" "$OUT"' "refuses while grouped parts or snowmobile orders exist"; fi
check '[[ "$(has_m21)" == "1" && "$(data)" == "$DATA_BEFORE" ]]' "nothing changed after the refusals"

if rollback "$DISCARD"; then
  check 'grep -q "Rollback complete" "$OUT"' "rollback completes when the groups are explicitly discarded"
else
  not_ok "rollback completes when the groups are explicitly discarded"; cat "$OUT"
fi
check '[[ "$(has_m21)" == "0" ]]' "the new columns are removed"
check '[[ -z "$(query "select 1 from supabase_migrations.schema_migrations where version = '\''20261209090000'\''")" ]]' \
  "the Migration 21 history entry is removed"
check '[[ "$(fingerprint)" == "$BEFORE_EMPTY" ]]' "every other column, constraint, index, trigger, policy, function and grant is unchanged"
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "parts, stock, history and shopping list items are unchanged"
check '[[ "$(query "select cardinality(private.cleanup_registry_problems())")" == "0" ]]' "the cleanup registry has no problems"
check '[[ -n "$(as_owner "select public.save_part(gen_random_uuid(), '\''{\"name\": \"Plug\"}'\'') ->> '\''part_id'\'';" | uuid_of)" ]]' \
  "parts still save"
FIRST="$(fingerprint)"

if reapply; then check '[[ "$(has_m21)" == "1" ]]' "Migration 21 re-applies cleanly"; else not_ok "Migration 21 re-applies cleanly"; cat "$OUT"; fi
if rollback; then
  check '[[ "$(fingerprint)" == "$FIRST" ]]' "a second rollback (nothing to discard) leaves exactly the same Migration 20 state"
else
  not_ok "a second rollback (nothing to discard) leaves exactly the same Migration 20 state"; cat "$OUT"
fi
query "delete from public.part_transactions; delete from public.part_stock; delete from public.shopping_items; delete from public.parts;
  delete from public.sleds where id = '$SLED'; delete from auth.users;" > /dev/null

rm -f "$OUT"
if [[ $failures -eq 0 ]]; then
  echo "All Migration 21 rollback checks passed."
else
  echo "$failures Migration 21 rollback check(s) failed."
  exit 1
fi
