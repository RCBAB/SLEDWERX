#!/usr/bin/env bash
# Tests supabase/rollback/20261208090000_rollback.sql (Migration 20, Parts
# Inventory) against a THROWAWAY database that has Migrations 1-20 applied. It
# deletes every user in that database, so it must never point at the live
# project.
#
# It builds an inventory as the owner would (parts, stock, a service record
# that deducted a part, an issue with Parts Needed, a shopping list item), then
# checks that the rollback refuses without confirmation, while inventory data
# exists, and while the part-photos bucket holds a file; that with both
# confirmations it removes exactly Migration 20's objects, puts
# save_maintenance_entry back exactly as Migration 4 wrote it, and leaves every
# other column, constraint, trigger, policy, function, grant and registry row,
# and all other data (service records and their part lines, issues, readings,
# audit history), unchanged; and that the migration re-applies and rolls back
# again to the same state. It leaves the database at the Migration 19 state,
# so the Migration 19 rollback test can run afterwards.
#
# Usage (CI does this against the local Supabase stack):
#   THROWAWAY_DATABASE=yes PSQL="docker exec -i supabase_db_sledwerx psql -U postgres" \
#     scripts/test-migration-20-rollback.sh
set -euo pipefail

if [[ "${THROWAWAY_DATABASE:-}" != "yes" ]]; then
  echo "Refusing to run: set THROWAWAY_DATABASE=yes to confirm PSQL points at a disposable local database." >&2
  exit 1
fi
: "${PSQL:?PSQL must be set}"

ROLLBACK=supabase/rollback/20261208090000_rollback.sql
MIGRATION=supabase/migrations/20261208090000_parts_inventory.sql
M4=supabase/migrations/20261118090000_service_records.sql
CONFIRM="set sledwerx.confirm_rollback = '20261208090000';"
DISCARD="set sledwerx.rollback_discard_inventory = 'yes';"
OWNER=99999999-9999-9999-9999-999999999920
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
    echo "insert into supabase_migrations.schema_migrations (version, name) values ('20261208090000', 'parts_inventory');";
    echo "commit;"; } | psql_run > "$OUT" 2>&1
}
as_owner() { query "begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$OWNER\",\"role\":\"authenticated\"}'; $1 commit;"; }
uuid_of() { grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1; }
has_m20() { [[ -n "$(query "select to_regclass('public.parts')")" ]] && echo 1 || echo 0; }

# Migration 20's own objects, excluded from the "before" fingerprint so it can
# be compared with the state after the rollback.
M20_TABLES="'parts','part_numbers','part_locations','part_stock','part_transactions','part_sled_fits','part_vehicle_fits','inventory_photos','shopping_items','issue_parts_needed','part_inventory'"
M20_FNS="'adjust_part_stock','transfer_part_stock','save_part','find_part_matches','issue_parts_availability','receive_shopping_item','delete_service_record','restore_service_record','resolve_issue_with_parts','import_parts','inventory_return_entry','inventory_rededuct_entry','inventory_install','inventory_lock_part','inventory_check_location','inventory_change','inventory_check_quantity','tg_inventory_guard','tg_inventory_child_check','tg_part_locations_check','tg_shopping_items_check','tg_issue_parts_needed_check','tg_sled_issues_parts_cascade','tg_entry_parts_inventory_link','inventory_derived_key','normalize_part_number','save_maintenance_entry'"
fingerprint() {
  query "
    select 'col '||table_name||'.'||column_name||' '||data_type||' '||is_nullable||' '||coalesce(column_default,'') from information_schema.columns
      where table_schema in ('public', 'private') and table_name not in ($M20_TABLES)
        and not (table_name = 'maintenance_entry_parts' and column_name = 'part_id')
    union all select 'pol '||tablename||' '||policyname||' '||coalesce(qual,'')||' '||coalesce(with_check,'') from pg_policies
      where schemaname in ('public','storage') and tablename not in ($M20_TABLES) and policyname not like 'SledWerx part photos:%'
    union all select 'trg '||tgrelid::regclass::text||' '||tgname||' '||md5(pg_get_triggerdef(oid)) from pg_trigger
      where not tgisinternal and tgrelid::regclass::text like 'public.%'
        and replace(tgrelid::regclass::text, 'public.', '') not in ($M20_TABLES)
        and not (tgrelid = 'public.maintenance_entry_parts'::regclass and tgname = 'inventory_link')
        and not (tgrelid = 'public.sled_issues'::regclass and tgname = 'cascade_parts_needed')
    union all select 'con '||conrelid::regclass::text||' '||conname||' '||md5(pg_get_constraintdef(oid)) from pg_constraint
      where connamespace = 'public'::regnamespace and replace(conrelid::regclass::text, 'public.', '') not in ($M20_TABLES)
        and conname <> 'maintenance_entry_parts_part_id_fkey'
    union all select 'idx '||indexrelid::regclass::text||' '||md5(pg_get_indexdef(indexrelid)) from pg_index
      where indrelid::regclass::text like 'public.%' and replace(indrelid::regclass::text, 'public.', '') not in ($M20_TABLES)
        and indexrelid::regclass::text <> 'maintenance_entry_parts_part_idx'
    union all select 'fn '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid))||' '||coalesce(p.proacl::text,'')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.proname not in ($M20_FNS)
    union all select 'fnacl save_maintenance_entry '||coalesce(p.proacl::text,'')||' '||p.prosecdef from pg_proc p where p.proname = 'save_maintenance_entry'
    union all select 'reg '||table_name||' '||sort_order||' '||expiry||' '||result_key from private.cleanup_record_tables where table_name not in ($M20_TABLES)
    union all select 'bucket '||bucket_id from private.storage_cleanup_buckets where bucket_id <> 'part-photos'
    union all select 'ref '||bucket_id||' '||table_name||'.'||column_name from private.storage_reference_columns where bucket_id <> 'part-photos'
    union all select 'grant '||grantee||' '||table_name||' '||privilege_type from information_schema.role_table_grants
      where table_schema in ('public', 'private') and table_name not in ($M20_TABLES)
    order by 1;"
}
# All other data (service record part lines without Migration 20's column).
data() {
  query "select md5(concat_ws('|',
    (select string_agg((to_jsonb(x) - 'part_id')::text, ',' order by x.id) from public.maintenance_entry_parts x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.maintenance_entries x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.sled_issues x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.sled_readings x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.maintenance_plans x),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from public.audit_log x)));"
}
# save_maintenance_entry's body as Migration 4 wrote it, and as installed.
m4_body() { awk 'NR >= 198 && NR <= 316' "$M4" | awk '/^as \$\$$/ { on = 1; next } /^\$\$;$/ { on = 0 } on' | md5sum | cut -d' ' -f1; }
installed_body() { query "select prosrc from pg_proc where oid = 'public.save_maintenance_entry'::regproc" | sed -e '1{/^$/d}' -e '${/^$/d}' | md5sum | cut -d' ' -f1; }

check '! ls supabase/migrations | grep -qi rollback' "no rollback script is inside supabase/migrations/"
check '[[ "$(has_m20)" == "1" ]]' "Migration 20 is applied before the test"
check '[[ "$(installed_body)" != "$(m4_body)" ]]' "Migration 20's save_maintenance_entry is installed"

# --- An inventory, used as in the app ---------------------------------------
query "insert into auth.users (id, email, email_confirmed_at) values ('$OWNER', 'rollback20-inventory@example.com', now());" > /dev/null
SLED="$(as_owner "select public.create_sled('Polaris', 'RMK', 2024, 100, 5);" | uuid_of)"
LOC="$(as_owner "insert into public.part_locations (name) values ('Shelf') returning id;" | uuid_of)"
PART="$(as_owner "select public.save_part(gen_random_uuid(), '{\"name\": \"Drive belt\"}', '[{\"number\": \"3211180\", \"kind\": \"primary\"}]', array['$SLED'::uuid], null, '[{\"location_id\": \"$LOC\", \"quantity\": 3}]') ->> 'part_id';" | uuid_of)"
as_owner "select public.save_maintenance_entry(gen_random_uuid(), '$SLED', current_date, 'Belt change', p_reading => '{\"odometer_mi\": 150}'::jsonb,
  p_parts => '[{\"name\": \"Drive belt\", \"quantity\": 1, \"unit_cost\": 190, \"part_id\": \"$PART\", \"location_id\": \"$LOC\", \"deduct\": true}, {\"name\": \"Grease\"}]');" > /dev/null
ISSUE="$(as_owner "insert into public.sled_issues (sled_id, title) values ('$SLED', 'Belt glazed') returning id;" | uuid_of)"
as_owner "insert into public.issue_parts_needed (issue_id, name, part_number, quantity) values ('$ISSUE', 'Drive belt', '321-1180', 1);
  insert into public.shopping_items (part_id, name, quantity) values ('$PART', 'Drive belt', 2);" > /dev/null
check '[[ "$(query "select sum(quantity) from public.part_stock where part_id = '\''$PART'\''")" == "2.00" ]]' \
  "Migration 20: a service record deducted one of three belts"
BEFORE_SCHEMA="$(fingerprint)"
DATA_BEFORE="$(data)"

# --- Refusals ---------------------------------------------------------------
if psql_run < "$ROLLBACK" > "$OUT" 2>&1; then not_ok "refuses to run without confirmation"; else
  check 'grep -q "Rollback not confirmed" "$OUT"' "refuses to run without confirmation"; fi
check '[[ "$(has_m20)" == "1" && "$(data)" == "$DATA_BEFORE" ]]' "nothing changed after the refusal"
if rollback; then not_ok "refuses while inventory data exists"; else
  check 'grep -q "Inventory data exists" "$OUT"' "refuses while inventory data exists"; fi
check '[[ "$(has_m20)" == "1" && "$(data)" == "$DATA_BEFORE" ]]' "nothing changed after that refusal either"
query "insert into storage.objects (bucket_id, name, owner_id) values ('part-photos', '$OWNER/$(query "select gen_random_uuid()").jpg', '$OWNER');" > /dev/null
if rollback "$DISCARD"; then not_ok "refuses while the part-photos bucket holds a file"; else
  check 'grep -q "the part-photos bucket contains 1 file" "$OUT"' "refuses while the part-photos bucket holds a file, even when discarding"; fi
query "begin; select set_config('storage.allow_delete_query', 'true', true); delete from storage.objects where bucket_id = 'part-photos'; commit;" > /dev/null
check '[[ "$(has_m20)" == "1" && "$(data)" == "$DATA_BEFORE" ]]' "nothing changed after that refusal"

# --- Rollback ---------------------------------------------------------------
if rollback "$DISCARD"; then
  check 'grep -q "Rollback complete" "$OUT"' "rollback completes when inventory data is explicitly discarded"
else
  not_ok "rollback completes when inventory data is explicitly discarded"; cat "$OUT"
fi
check '[[ "$(has_m20)" == "0" ]]' "the inventory tables are removed"
check '[[ -z "$(query "select 1 from information_schema.columns where table_name = '\''maintenance_entry_parts'\'' and column_name = '\''part_id'\''")" ]]' \
  "the part line link column is removed"
check '[[ -z "$(query "select 1 from storage.buckets where id = '\''part-photos'\''")" ]]' "the part-photos bucket is removed"
check '[[ -z "$(query "select 1 from supabase_migrations.schema_migrations where version = '\''20261208090000'\''")" ]]' \
  "the Migration 20 history entry is removed"
check '[[ "$(installed_body)" == "$(m4_body)" ]]' "save_maintenance_entry is exactly Migration 4's again"
check '[[ "$(fingerprint)" == "$BEFORE_SCHEMA" ]]' "every other column, constraint, index, trigger, policy, function, grant and registry row is unchanged"
check '[[ "$(data)" == "$DATA_BEFORE" ]]' "all other data is unchanged (service records and part lines, issues, readings, board, audit history)"
check '[[ "$(query "select cardinality(private.cleanup_registry_problems())")" == "0" ]]' "the cleanup registry has no problems"
check '[[ -n "$(as_owner "select public.save_maintenance_entry(gen_random_uuid(), '\''$SLED'\'', current_date, '\''Oil'\'', p_parts => '\''[{\"name\": \"Oil\", \"quantity\": 2}]'\'');" | uuid_of)" ]]' \
  "service records with parts still save"
FIRST="$(fingerprint)"

# --- Re-apply, then roll back again ----------------------------------------
if reapply; then check '[[ "$(has_m20)" == "1" ]]' "Migration 20 re-applies cleanly"; else not_ok "Migration 20 re-applies cleanly"; cat "$OUT"; fi
check '[[ "$(query "select count(*) from public.maintenance_entry_parts where part_id is not null")" == "0" ]]' \
  "re-applied: existing part lines have no inventory link"
check '[[ "$(query "select cardinality(private.cleanup_registry_problems())")" == "0" ]]' "re-applied: the cleanup registry has no problems"
if rollback; then
  check '[[ "$(fingerprint)" == "$FIRST" && "$(installed_body)" == "$(m4_body)" ]]' \
    "a second rollback (nothing to discard) leaves exactly the same Migration 19 state"
else
  not_ok "a second rollback (nothing to discard) leaves exactly the same Migration 19 state"; cat "$OUT"
fi
query "delete from public.sleds where id = '$SLED'; delete from auth.users;" > /dev/null

rm -f "$OUT"
if [[ $failures -eq 0 ]]; then
  echo "All Migration 20 rollback checks passed."
else
  echo "$failures Migration 20 rollback check(s) failed."
  exit 1
fi
