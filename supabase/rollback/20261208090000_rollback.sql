-- =============================================================================
-- SledWerx — ROLLBACK for Migration 20
--   20261208090000_parts_inventory.sql (Parts Inventory, Observation #2)
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Removes Migration 20's tables (parts, numbers, locations, stock, history,
--   compatibility, photos, shopping list, issue Parts Needed), view, functions,
--   triggers, the maintenance_entry_parts.part_id column, the part-photos
--   bucket and its policies, its cleanup registry rows, and its
--   migration-history entry. All in ONE transaction.
-- * Puts save_maintenance_entry back exactly as Migration 4 defined it (same
--   signature and grants).
-- * Service records, their part lines (names, numbers, quantities, costs),
--   issues, readings and the audit history stay. Stock already deducted is not
--   given back anywhere: inventory simply no longer exists.
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261208090000';
-- * REFUSES while any inventory data exists (it would be lost), unless also
--   confirmed:
--       set sledwerx.rollback_discard_inventory = 'yes';
-- * REFUSES (always) while the part-photos bucket holds files.
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

-- 1. Safety checks.
do $$
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261208090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261208090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  if to_regclass('public.parts') is null then
    raise exception 'Migration 20 (parts inventory) is not applied here. Nothing was changed.';
  end if;
end $$;

set local lock_timeout = '10s';
lock table public.parts, public.part_numbers, public.part_locations, public.part_stock, public.part_transactions,
  public.part_sled_fits, public.part_vehicle_fits, public.inventory_photos, public.shopping_items,
  public.issue_parts_needed, public.maintenance_entry_parts
in share row exclusive mode;

do $$
declare
  v_files integer;
  v_rows integer;
begin
  select count(*) into v_files from storage.objects where bucket_id = 'part-photos';
  if v_files > 0 then
    raise exception 'Rollback aborted: the part-photos bucket contains % file(s). Fix forward instead. Nothing was changed.', v_files;
  end if;
  select (select count(*) from public.parts) + (select count(*) from public.part_locations)
       + (select count(*) from public.shopping_items) + (select count(*) from public.issue_parts_needed)
       + (select count(*) from public.part_transactions) + (select count(*) from public.inventory_photos)
       + (select count(*) from public.maintenance_entry_parts where part_id is not null)
  into v_rows;
  if v_rows > 0 and current_setting('sledwerx.rollback_discard_inventory', true) is distinct from 'yes' then
    raise exception 'Inventory data exists (% rows: parts, locations, shopping list, Parts Needed, stock history, photos, linked part lines). It would be lost. To discard it, also run  set sledwerx.rollback_discard_inventory = ''yes'';  first. Nothing was changed.',
      v_rows;
  end if;
end $$;

-- 2. Cleanup registry rows (Migration 8) and the part-photos bucket (empty,
--    checked above). Supabase may block direct deletes from storage tables;
--    this setting allows it for this transaction only.
do $$
begin
  if to_regclass('private.cleanup_record_tables') is not null then
    delete from private.storage_reference_columns where bucket_id = 'part-photos';
    delete from private.storage_cleanup_buckets where bucket_id = 'part-photos';
    delete from private.cleanup_record_tables
    where table_name in ('inventory_photos', 'part_numbers', 'part_sled_fits', 'part_vehicle_fits', 'issue_parts_needed',
                         'shopping_items', 'parts', 'part_locations');
  end if;
end $$;
drop policy if exists "SledWerx part photos: owners can view" on storage.objects;
drop policy if exists "SledWerx part photos: owners can upload" on storage.objects;
drop policy if exists "SledWerx part photos: owners can remove" on storage.objects;
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.buckets where id = 'part-photos';

-- 3. save_maintenance_entry exactly as in Migration 4 (20261118090000).
create or replace function public.save_maintenance_entry(
  p_idempotency_key uuid,
  p_sled_id uuid,
  p_performed_on date,
  p_title text,
  p_done_by text default null,
  p_notes text default null,
  p_labor_cost numeric default null,
  p_other_cost numeric default null,
  p_completed boolean default true,
  p_reading jsonb default null,
  p_tasks jsonb default '[]'::jsonb,
  p_parts jsonb default '[]'::jsonb,
  p_category text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tasks jsonb := coalesce(p_tasks, '[]'::jsonb);
  v_parts jsonb := coalesce(p_parts, '[]'::jsonb);
  v_entry_id uuid;
  v_reading_id uuid;
  v_existing record;
  v_constraint text;
begin
  if v_uid is null then
    raise exception 'Sign in to save maintenance.' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required.' using errcode = '22023';
  end if;
  if p_reading is not null and jsonb_typeof(p_reading) <> 'object' then
    raise exception 'p_reading must be an object.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_tasks) <> 'array' or jsonb_typeof(v_parts) <> 'array' then
    raise exception 'p_tasks and p_parts must be arrays.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_tasks) > 100 or jsonb_array_length(v_parts) > 100 then
    raise exception 'An entry can have at most 100 tasks and 100 parts.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_tasks) t
    where jsonb_typeof(t) <> 'object'
       or (coalesce(t ->> 'task_id', '') = '' and coalesce(btrim(t ->> 'task_name'), '') = '')
  ) then
    raise exception 'Each task needs a task_id or a task_name.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_parts) p where jsonb_typeof(p) <> 'object') then
    raise exception 'Each part must be an object.' using errcode = '22023';
  end if;

  -- Already saved by this user with this key: return it, save nothing.
  select e.id, e.sled_id, e.reading_id into v_existing
  from public.maintenance_entries e
  where e.created_by = v_uid and e.client_request_id = p_idempotency_key;
  if found then
    if v_existing.sled_id is distinct from p_sled_id then
      raise exception 'This idempotency key was already used for a different snowmobile.' using errcode = '22023';
    end if;
    return jsonb_build_object('entry_id', v_existing.id, 'reading_id', v_existing.reading_id, 'duplicate', true);
  end if;

  begin
    if p_reading is not null then
      insert into public.sled_readings (
        sled_id, read_on, odometer_mi, engine_hours, odometer_reset, hour_meter_reset, engine_event, note
      )
      select p_sled_id, coalesce(r.read_on, p_performed_on), r.odometer_mi, r.engine_hours,
             coalesce(r.odometer_reset, false), coalesce(r.hour_meter_reset, false), r.engine_event, r.note
      from jsonb_to_record(p_reading) as r(
        read_on date, odometer_mi numeric, engine_hours numeric, odometer_reset boolean,
        hour_meter_reset boolean, engine_event public.engine_event, note text
      )
      returning id into v_reading_id;
    end if;

    insert into public.maintenance_entries (
      sled_id, performed_on, title, category, done_by, notes, labor_cost, other_cost, completed,
      reading_id, client_request_id
    ) values (
      p_sled_id, p_performed_on, p_title, p_category, p_done_by, p_notes, p_labor_cost, p_other_cost,
      coalesce(p_completed, true), v_reading_id, p_idempotency_key
    )
    returning id into v_entry_id;

    insert into public.maintenance_entry_tasks (entry_id, task_id, task_name, done, note, position)
    select v_entry_id, t.task_id, nullif(btrim(t.task_name), ''), coalesce(t.done, true), t.note, (t.ord - 1)::integer
    from rows from (jsonb_to_recordset(v_tasks) as (task_id uuid, task_name text, done boolean, note text))
         with ordinality as t(task_id, task_name, done, note, ord);

    insert into public.maintenance_entry_parts (entry_id, name, brand, part_number, supplier, quantity, unit_cost, note)
    select v_entry_id, p.name, p.brand, p.part_number, p.supplier, coalesce(p.quantity, 1), p.unit_cost, p.note
    from jsonb_to_recordset(v_parts) as p(
      name text, brand text, part_number text, supplier text, quantity numeric, unit_cost numeric, note text
    );
  exception
    when unique_violation then
      -- A simultaneous submission with the same key won the race: everything
      -- in this block (including the reading) is undone; return the winner.
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'maintenance_entries_client_request_uniq' then
        select e.id, e.sled_id, e.reading_id into v_existing
        from public.maintenance_entries e
        where e.created_by = v_uid and e.client_request_id = p_idempotency_key;
        if found and v_existing.sled_id is not distinct from p_sled_id then
          return jsonb_build_object('entry_id', v_existing.id, 'reading_id', v_existing.reading_id, 'duplicate', true);
        end if;
      end if;
      raise;
  end;

  return jsonb_build_object('entry_id', v_entry_id, 'reading_id', v_reading_id, 'duplicate', false);
end;
$$;

-- 4. Public functions and the view.
drop function public.adjust_part_stock(uuid, uuid, text, numeric, uuid, text, text, date);
drop function public.transfer_part_stock(uuid, uuid, numeric, uuid, uuid, text, date);
drop function public.save_part(uuid, jsonb, jsonb, uuid[], jsonb, jsonb);
drop function public.find_part_matches(text[]);
drop function public.issue_parts_availability(uuid);
drop function public.receive_shopping_item(uuid, uuid, integer, numeric, text, uuid, uuid, date);
drop function public.delete_service_record(uuid, integer, boolean);
drop function public.restore_service_record(uuid, boolean);
drop function public.resolve_issue_with_parts(uuid, uuid, integer, date, text, uuid, jsonb);
drop function public.import_parts(uuid, jsonb);
drop view public.part_inventory;

-- 5. Private stock functions (before the tables: inventory_lock_part returns a parts row).
drop function private.inventory_return_entry(uuid);
drop function private.inventory_rededuct_entry(uuid);
drop function private.inventory_install(uuid, uuid, numeric, date, uuid, uuid, uuid, uuid, integer);
drop function private.inventory_lock_part(uuid);
drop function private.inventory_check_location(uuid);
drop function private.inventory_change(uuid, uuid, numeric);
drop function private.inventory_check_quantity(numeric);

-- 6. Triggers on existing tables, then the new tables (their own triggers,
--    policies, indexes and constraints go with them).
drop trigger inventory_link on public.maintenance_entry_parts;
drop trigger cascade_parts_needed on public.sled_issues;
drop index public.maintenance_entry_parts_part_idx;
alter table public.maintenance_entry_parts drop column part_id;
drop table public.issue_parts_needed;
drop table public.part_transactions;
drop table public.shopping_items;
drop table public.inventory_photos;
drop table public.part_vehicle_fits;
drop table public.part_sled_fits;
drop table public.part_stock;
drop table public.part_numbers;
drop table public.part_locations;
drop table public.parts;

-- 7. Trigger functions and helpers (after their triggers' tables).
drop function private.tg_inventory_guard();
drop function private.tg_inventory_child_check();
drop function private.tg_part_locations_check();
drop function private.tg_shopping_items_check();
drop function private.tg_issue_parts_needed_check();
drop function private.tg_sled_issues_parts_cascade();
drop function private.tg_entry_parts_inventory_link();
drop function private.inventory_derived_key(uuid, text, integer);
drop function private.normalize_part_number(text);

-- 8. Migration history.
delete from supabase_migrations.schema_migrations where version = '20261208090000';

-- 9. Verify.
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public'
               and c.relname in ('parts', 'part_numbers', 'part_locations', 'part_stock', 'part_transactions', 'part_sled_fits',
                                 'part_vehicle_fits', 'inventory_photos', 'shopping_items', 'issue_parts_needed', 'part_inventory'))
     or exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'maintenance_entry_parts' and column_name = 'part_id')
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('public', 'private')
                  and (p.proname like 'inventory\_%' or p.proname like 'tg\_inventory\_%'
                       or p.proname in ('adjust_part_stock', 'transfer_part_stock', 'save_part', 'find_part_matches',
                                        'issue_parts_availability', 'receive_shopping_item', 'delete_service_record',
                                        'restore_service_record', 'resolve_issue_with_parts', 'import_parts',
                                        'normalize_part_number', 'tg_part_locations_check', 'tg_shopping_items_check',
                                        'tg_issue_parts_needed_check', 'tg_sled_issues_parts_cascade',
                                        'tg_entry_parts_inventory_link')))
     or pg_get_functiondef('public.save_maintenance_entry(uuid,uuid,date,text,text,text,numeric,numeric,boolean,jsonb,jsonb,jsonb,text)'::regprocedure) like '%inventory%'
     or exists (select 1 from storage.buckets where id = 'part-photos')
     or exists (select 1 from pg_policies where schemaname = 'storage' and policyname like 'SledWerx part photos:%')
     or (to_regclass('private.cleanup_record_tables') is not null and cardinality(private.cleanup_registry_problems()) <> 0) then
    raise exception 'Rollback verification failed. Nothing was changed.';
  end if;
  raise notice 'Rollback complete: Migration 20 (parts inventory) removed; Migrations 1-19 untouched.';
end $$;

commit;
