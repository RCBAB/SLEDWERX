-- =============================================================================
-- SledWerx — ROLLBACK for Migration 15
--   20261130090000_suspension_setup_management.sql
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Removes drafts, deleting one Trail and the setup-management functions,
--   and puts back exactly what Migrations 7 and 9 had: the revision and
--   feedback checks, sled-wide numbering, activate_suspension_configuration,
--   unique numbers per snowmobile, a required number, and the foreign key on
--   restored_from_revision_id, and drops the Trail number counter
--   (private.suspension_setup_numbers). Also removes Migration 15's migration-history
--   entry. All in ONE transaction.
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261130090000';
-- * REFUSES (fix forward instead) while anything only Migration 15 can hold
--   exists: a draft (even in Recently Deleted), a Trail deleted on its own, a
--   Trail number used twice on a snowmobile (a setup started again at Trail
--   1), or a restored Trail whose original was permanently deleted.
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

-- 1. Safety checks.
do $$
declare
  v_rows bigint;
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261130090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261130090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'sleds' and column_name = 'photo_fit') then
    raise exception 'Rollback aborted: Migration 16 (snowmobile photo framing) is applied. Roll back Migration 16 first.';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'suspension_revisions' and column_name = 'is_draft') then
    execute 'select count(*) from public.suspension_revisions where is_draft' into v_rows;
    if v_rows > 0 then
      raise exception 'Rollback aborted: % initial setup draft(s) exist (some may be in Recently Deleted). Fix forward instead.', v_rows;
    end if;
  end if;
  select count(*) into v_rows from public.suspension_revisions r
  join public.suspension_setups s on s.id = r.setup_id
  where r.deleted_at is not null and r.deleted_at is distinct from s.deleted_at;
  if v_rows > 0 then
    raise exception 'Rollback aborted: % Trail(s) were deleted on their own. Fix forward instead.', v_rows;
  end if;
  select count(*) into v_rows from (
    select 1 from public.suspension_revisions group by sled_id, config_number having count(*) > 1) d;
  if v_rows > 0 then
    raise exception 'Rollback aborted: % Trail number(s) are used twice on a snowmobile. Fix forward instead.', v_rows;
  end if;
  select count(*) into v_rows from public.suspension_revisions r
  where r.restored_from_revision_id is not null
    and not exists (select 1 from public.suspension_revisions o where o.id = r.restored_from_revision_id);
  if v_rows > 0 then
    raise exception 'Rollback aborted: % restored Trail(s) refer to a Trail that was permanently deleted. Fix forward instead.', v_rows;
  end if;
end $$;

-- 2. Migration 15's functions and triggers.
drop function if exists public.save_suspension_draft(uuid, jsonb, text, text, text, numeric, numeric, integer);
drop function if exists public.finalize_suspension_draft(uuid, integer, boolean);
drop function if exists public.delete_suspension_trail(uuid, integer, uuid, boolean);
drop function if exists public.delete_suspension_setup(uuid, boolean);
drop trigger if exists cascade_trail on public.suspension_revisions;
drop function if exists private.tg_suspension_revisions_cascade();
drop trigger if exists restore_check on public.suspension_setups;
drop trigger if exists restore_active on public.suspension_setups;
drop function if exists private.tg_suspension_setups_restore_check();
drop function if exists private.tg_suspension_setups_restore_active();

-- 3. Migrations 7 and 9's functions, exactly as they were.
create or replace function private.tg_suspension_revisions_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_setup record;
  v_values jsonb := '{}'::jsonb;
  v_key text;
  v_entry jsonb;
  v_value text;
  v_setting record;
begin
  if tg_op = 'UPDATE' then
    -- Only moving into / out of Recently Deleted together with the setup.
    if (to_jsonb(new) - array['deleted_at', 'deleted_by', 'updated_at', 'updated_by', 'version'])
       is distinct from (to_jsonb(old) - array['deleted_at', 'deleted_by', 'updated_at', 'updated_by', 'version']) then
      raise exception 'Suspension revisions cannot be changed. Save a new revision instead.' using errcode = '42501';
    end if;
    if new.deleted_at is distinct from old.deleted_at
       and new.deleted_at is distinct from (select s.deleted_at from public.suspension_setups s where s.id = new.setup_id) then
      raise exception 'Revisions are deleted and restored together with their setup.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- One revision at a time per setup, so numbers never collide.
  perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_setup:' || new.setup_id::text, 0));

  select s.sled_id, s.deleted_at into v_setup from public.suspension_setups s where s.id = new.setup_id;
  if not found then
    raise exception 'Setup not found.' using errcode = '23503';
  end if;
  if v_setup.deleted_at is not null then
    raise exception 'Restore this setup before changing it.' using errcode = '42501';
  end if;
  new.sled_id := v_setup.sled_id;
  new.revision_number := coalesce(
    (select max(r.revision_number) from public.suspension_revisions r where r.setup_id = new.setup_id), 0) + 1;

  if new.restored_from_revision_id is not null and not exists (
    select 1 from public.suspension_revisions r
    where r.id = new.restored_from_revision_id and r.setup_id = new.setup_id
  ) then
    raise exception 'Only a revision of the same setup can be restored.' using errcode = '23514';
  end if;

  -- Values: {"<setting id>": {"value": "..."}} for current settings of this sled.
  if new.setting_values is null or jsonb_typeof(new.setting_values) <> 'object' then
    raise exception 'Setting values must be an object.' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(new.setting_values)) > 200 then
    raise exception 'A revision can have at most 200 settings.' using errcode = '22023';
  end if;
  for v_key, v_entry in select * from jsonb_each(new.setting_values) loop
    if v_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Unknown setting.' using errcode = '22023';
    end if;
    select st.name, st.zone, st.unit, st.value_type into v_setting
    from public.suspension_settings st
    where st.id = v_key::uuid and st.sled_id = new.sled_id and st.deleted_at is null;
    if not found then
      raise exception 'That setting is not on this snowmobile.' using errcode = '23514';
    end if;
    v_value := case jsonb_typeof(v_entry)
      when 'object' then v_entry ->> 'value'
      when 'string' then v_entry #>> '{}'
      when 'number' then v_entry #>> '{}'
    end;
    v_value := btrim(v_value);
    if v_value is null or v_value = '' then
      continue; -- blank: left out of the snapshot
    end if;
    if char_length(v_value) > 200 then
      raise exception 'Setting values must be 200 characters or fewer.' using errcode = '22023';
    end if;
    if v_setting.value_type = 'number' and v_value !~ '^-?[0-9]+(\.[0-9]+)?$' then
      raise exception 'Enter a number for %.', v_setting.name using errcode = '22023';
    end if;
    v_values := v_values || jsonb_build_object(v_key, jsonb_build_object(
      'value', v_value, 'name', v_setting.name, 'zone', v_setting.zone,
      'unit', v_setting.unit, 'type', v_setting.value_type));
  end loop;
  new.setting_values := v_values;
  return new;
end;
$$;

create or replace function private.tg_suspension_feedback_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_revision record;
begin
  if tg_op = 'UPDATE' and new.revision_id is distinct from old.revision_id then
    raise exception 'Feedback cannot be moved to another revision.' using errcode = '42501';
  end if;
  select r.sled_id, r.deleted_at into v_revision from public.suspension_revisions r where r.id = new.revision_id;
  if not found then
    raise exception 'Revision not found.' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' then
    new.sled_id := v_revision.sled_id;
    if v_revision.deleted_at is not null then
      raise exception 'Restore this setup before adding feedback.' using errcode = '42501';
    end if;
  end if;
  if new.ridden_on > current_date + 1
     and (tg_op = 'INSERT' or new.ridden_on is distinct from old.ridden_on) then
    raise exception 'The ride date cannot be in the future.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function private.tg_suspension_revisions_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state record;
begin
  perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || new.sled_id::text, 0));
  new.config_number := coalesce(
    (select max(r.config_number) from public.suspension_revisions r where r.sled_id = new.sled_id), 0) + 1;
  if new.ski_model is null and new.carbide_length is null then
    select st.ski_model, st.carbide_length into v_state from public.sled_suspension_state st where st.sled_id = new.sled_id;
    if found then
      new.ski_model := v_state.ski_model;
      new.carbide_length := v_state.carbide_length;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists number on public.suspension_revisions;
create trigger number before insert on public.suspension_revisions
  for each row execute function private.tg_suspension_revisions_number();

create or replace function public.activate_suspension_configuration(
  p_revision_id uuid,
  p_equipment_installed boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rev record;
  v_state record;
  v_mismatch boolean;
begin
  if auth.uid() is null then
    raise exception 'Sign in to change the active configuration.' using errcode = '42501';
  end if;
  select r.id, r.sled_id, r.config_number, r.ski_model, r.carbide_length, r.deleted_at into v_rev
  from public.suspension_revisions r where r.id = p_revision_id;
  if not found or not private.has_sled_permission(v_rev.sled_id, 'view') then
    raise exception 'Configuration not found.' using errcode = 'P0002';
  end if;
  if not private.has_sled_permission(v_rev.sled_id, 'add_records') then
    raise exception 'You do not have permission to change this snowmobile''s suspension.' using errcode = '42501';
  end if;
  if v_rev.deleted_at is not null then
    raise exception 'Configuration not found.' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || v_rev.sled_id::text, 0));

  select st.active_revision_id, st.ski_model, st.carbide_length into v_state
  from public.sled_suspension_state st where st.sled_id = v_rev.sled_id;
  if v_state.active_revision_id is not distinct from v_rev.id then
    return jsonb_build_object('revision_id', v_rev.id, 'config_number', v_rev.config_number, 'already_active', true);
  end if;

  v_mismatch := (v_rev.ski_model is not null and v_rev.ski_model is distinct from v_state.ski_model)
             or (v_rev.carbide_length is not null and v_rev.carbide_length is distinct from v_state.carbide_length);
  if v_mismatch and not coalesce(p_equipment_installed, false) then
    raise exception 'Trail % uses different skis or carbides than the ones installed. Confirm the equipment is installed first.', v_rev.config_number
      using errcode = 'P0001', hint = 'equipment_mismatch';
  end if;

  insert into public.sled_suspension_state (sled_id, active_revision_id, ski_model, carbide_length)
  values (v_rev.sled_id, v_rev.id, v_rev.ski_model, v_rev.carbide_length)
  on conflict (sled_id) do update
    set active_revision_id = excluded.active_revision_id,
        ski_model = coalesce(excluded.ski_model, public.sled_suspension_state.ski_model),
        carbide_length = coalesce(excluded.carbide_length, public.sled_suspension_state.carbide_length);

  return jsonb_build_object('revision_id', v_rev.id, 'config_number', v_rev.config_number, 'already_active', false,
    'equipment_changed', v_mismatch);
end;
$$;

drop table if exists private.suspension_setup_numbers;
drop function if exists private.suspension_snapshot(uuid, jsonb);
drop function if exists private.suspension_has_trails(uuid);

-- 4. Columns, constraints and indexes (checked above: no drafts, numbers unique per snowmobile).
drop index if exists public.suspension_revisions_one_draft;
drop index if exists public.suspension_revisions_config_number_uniq;
alter table public.suspension_revisions drop constraint if exists suspension_revisions_draft_number;
alter table public.suspension_revisions drop column if exists is_draft;
alter table public.suspension_revisions alter column config_number set not null;
create unique index suspension_revisions_config_number_uniq on public.suspension_revisions (sled_id, config_number);
alter table public.suspension_revisions
  add constraint suspension_revisions_restored_from_revision_id_fkey
  foreign key (restored_from_revision_id) references public.suspension_revisions (id);

-- 5. Migration history.
delete from supabase_migrations.schema_migrations where version = '20261130090000';

-- 6. Verify.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'suspension_revisions' and column_name = 'is_draft')
     or exists (select 1 from pg_proc where proname in ('save_suspension_draft', 'finalize_suspension_draft', 'delete_suspension_trail',
                'delete_suspension_setup', 'suspension_snapshot', 'suspension_has_trails', 'tg_suspension_revisions_cascade',
                'tg_suspension_setups_restore_check', 'tg_suspension_setups_restore_active'))
     or exists (select 1 from pg_trigger where tgname in ('cascade_trail', 'restore_check', 'restore_active'))
     or to_regclass('private.suspension_setup_numbers') is not null
     or not exists (select 1 from pg_constraint where conname = 'suspension_revisions_restored_from_revision_id_fkey')
  then
    raise exception 'Rollback verification failed: Migration 15 objects remain. Nothing was changed.';
  end if;
  raise notice 'Rollback complete: Migration 15 removed; Migrations 1-14 untouched.';
end $$;

commit;
