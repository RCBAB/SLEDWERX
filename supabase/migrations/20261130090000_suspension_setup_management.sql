-- =============================================================================
-- SledWerx migration 15: suspension setup management
--
-- Development plan, item 4 (decisions approved 2026-11-30):
--
-- * Initial setup as a draft. While a snowmobile has no Trails, its first
--   configuration can be a DRAFT: a suspension_revisions row with
--   is_draft = true and no number. It may be incomplete and is updated in
--   place over any number of sessions (values, note, mileage / hours, skis and
--   carbides; measurement photos attach to it as to any Trail). It is never
--   active, takes no ride evaluations and creates no Trails. Finalizing it
--   (explicit confirmation) gives it the next number (Trail 1 on a new setup)
--   and makes it active. At most one draft per snowmobile; none once it has
--   Trails, and no Trail can be saved while a draft exists.
-- * Deleting one Trail (owners and editors): it moves to Recently Deleted
--   with its ride evaluations, photos and measurement photos; restoring it
--   brings them back and never changes the active Trail. The active Trail is
--   deleted only by delete_suspension_trail, which first makes another Trail
--   active (the usual skis and carbides check); the last Trail can't be
--   deleted on its own (delete the setup). Numbers are never reused (gaps
--   stay), even after a deleted Trail is permanently removed: each setup keeps
--   its highest number given (private.suspension_setup_numbers).
--   Later Trails are untouched: their values, turns, measurements and their
--   own (inherited) photo rows belong to them.
-- * Deleting the whole setup (owners and editors): every Trail and the draft
--   go to Recently Deleted; the settings list (names, zones, units, input
--   methods) and the installed skis and carbides stay. The next initial setup
--   starts again at Trail 1. That deleted setup can be restored only while the
--   newer one has no Trails or draft (and never with clashing numbers); then
--   its newest Trail becomes active if none is.
-- * Cleanup: restored_from_revision_id loses its foreign key (like
--   based_on_revision_id), so permanently deleting a Trail that a surviving
--   Trail was restored from can never fail; files stay while ANY row of any
--   Trail refers to them (Migrations 8 and 11, unchanged).
--
-- * Concurrency: every change to which Trails exist or which one is active
--   holds the snowmobile's suspension lock and reads the Trail again under it,
--   so two devices never act on what the other has just changed.
--
-- Existing data is not changed: every existing Trail is a finalized Trail
-- with its number, and nothing existing is deleted or renumbered.
-- Rollback (manual only): supabase/rollback/20261130090000_rollback.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Drafts, and numbers per setup (a new setup starts again at Trail 1)
-- -----------------------------------------------------------------------------
alter table public.suspension_revisions
  add column is_draft boolean not null default false;

alter table public.suspension_revisions alter column config_number drop not null;
alter table public.suspension_revisions
  add constraint suspension_revisions_draft_number check (is_draft = (config_number is null));

-- Numbers stay unique within a setup (also across Recently Deleted); across
-- the snowmobile they are kept unique by the numbering below and by the
-- setup restore check.
drop index public.suspension_revisions_config_number_uniq;
create unique index suspension_revisions_config_number_uniq
  on public.suspension_revisions (setup_id, config_number) where config_number is not null;

-- At most one draft per snowmobile.
create unique index suspension_revisions_one_draft
  on public.suspension_revisions (sled_id) where is_draft and deleted_at is null;

comment on column public.suspension_revisions.is_draft is
  'Migration 15: the initial setup, still a draft (no number, never active, editable). Finalizing makes it a Trail.';

-- The highest Trail number each setup has given, so a number is never given
-- again even after its Trail is permanently removed by the cleanup. Written
-- only by the numbering trigger. No foreign key: a row outlives a purged
-- setup harmlessly (setup ids are never reused), and the cleanup never has to
-- reach this table. Filled here from the existing Trails (nothing existing
-- changes).
create table private.suspension_setup_numbers (
  setup_id uuid primary key,
  last_number integer not null check (last_number > 0)
);
revoke all on private.suspension_setup_numbers from public, anon, authenticated;
insert into private.suspension_setup_numbers (setup_id, last_number)
select r.setup_id, max(r.config_number) from public.suspension_revisions r group by r.setup_id;

-- Informational only (no foreign key), like based_on_revision_id: a purge of
-- the Trail it was restored from must never fail or touch this Trail.
alter table public.suspension_revisions
  drop constraint suspension_revisions_restored_from_revision_id_fkey;

-- -----------------------------------------------------------------------------
-- 2. Values snapshot (Migration 7's rules, shared by new Trails and drafts)
-- -----------------------------------------------------------------------------
create function private.suspension_snapshot(p_sled_id uuid, p_values jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_values jsonb := '{}'::jsonb;
  v_key text;
  v_entry jsonb;
  v_value text;
  v_setting record;
begin
  -- Values: {"<setting id>": {"value": "..."}} for current settings of this sled.
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Setting values must be an object.' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_values)) > 200 then
    raise exception 'A revision can have at most 200 settings.' using errcode = '22023';
  end if;
  for v_key, v_entry in select * from jsonb_each(p_values) loop
    if v_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Unknown setting.' using errcode = '22023';
    end if;
    select st.name, st.zone, st.unit, st.value_type into v_setting
    from public.suspension_settings st
    where st.id = v_key::uuid and st.sled_id = p_sled_id and st.deleted_at is null;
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
  return v_values;
end;
$$;

-- Called by the revision check, which runs as the signed-in user (like Migration 7's inline code).
revoke all on function private.suspension_snapshot(uuid, jsonb) from public, anon;
grant execute on function private.suspension_snapshot(uuid, jsonb) to authenticated;

-- Whether the snowmobile has any (finalized) Trail in a setup that isn't deleted.
-- Answers only for snowmobiles the caller can view (false otherwise).
create function private.suspension_has_trails(p_sled_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_sled_permission(p_sled_id, 'view') and exists (
    select 1 from public.suspension_revisions r
    join public.suspension_setups s on s.id = r.setup_id and s.deleted_at is null
    where r.sled_id = p_sled_id and not r.is_draft and r.deleted_at is null
  );
$$;

revoke all on function private.suspension_has_trails(uuid) from public, anon;
grant execute on function private.suspension_has_trails(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Revisions: Migration 7's check, plus drafts and deleting one Trail
-- -----------------------------------------------------------------------------
create or replace function private.tg_suspension_revisions_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_setup record;
  v_meta constant text[] := array['deleted_at', 'deleted_by', 'updated_at', 'updated_by', 'version'];
  -- What a draft may change (Migration 15); config_number is set by "number" on finalizing.
  v_draft constant text[] := array['setting_values', 'note', 'odometer_mi', 'engine_hours', 'ski_model', 'carbide_length',
                                   'is_draft', 'config_number'];
begin
  if tg_op = 'UPDATE' then
    -- A draft: its values, note, meters and equipment change in place, and it
    -- can be finalized (never made a draft again).
    if old.is_draft and old.deleted_at is null and new.deleted_at is null then
      if (to_jsonb(new) - (v_meta || v_draft)) is distinct from (to_jsonb(old) - (v_meta || v_draft)) then
        raise exception 'Only a draft''s values, notes, mileage, hours and equipment can be changed.' using errcode = '42501';
      end if;
      new.setting_values := private.suspension_snapshot(new.sled_id, new.setting_values);
      return new;
    end if;
    if new.is_draft and not old.is_draft then
      raise exception 'A Trail cannot become a draft.' using errcode = '42501';
    end if;

    -- A Trail never changes: it only moves into or out of Recently Deleted.
    if (to_jsonb(new) - v_meta) is distinct from (to_jsonb(old) - v_meta) then
      raise exception 'Suspension revisions cannot be changed. Save a new revision instead.' using errcode = '42501';
    end if;
    if new.deleted_at is distinct from old.deleted_at then
      -- Under the snowmobile's suspension lock, so the checks below see what
      -- another device has just done (activating, deleting, restoring, finalizing).
      perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || old.sled_id::text, 0));
      select s.deleted_at into v_setup from public.suspension_setups s where s.id = new.setup_id;
      if new.deleted_at is not null then
        -- With its setup (Migration 7), or on its own (Migration 15).
        if new.deleted_at is distinct from v_setup.deleted_at then
          if exists (select 1 from public.sled_suspension_state st
                     where st.sled_id = old.sled_id and st.active_revision_id = old.id) then
            raise exception 'Make another Trail active before deleting this one.' using errcode = '23514', hint = 'active_trail';
          end if;
          if not old.is_draft and not exists (
            select 1 from public.suspension_revisions r
            join public.suspension_setups s on s.id = r.setup_id and s.deleted_at is null
            where r.sled_id = old.sled_id and r.id <> old.id and not r.is_draft and r.deleted_at is null
          ) then
            raise exception 'This is the only Trail. Delete the suspension setup instead.' using errcode = '23514', hint = 'last_trail';
          end if;
        end if;
      else
        if v_setup.deleted_at is not null then
          raise exception 'Restore the suspension setup to bring this Trail back.' using errcode = '23514', hint = 'setup_deleted';
        end if;
        -- A draft only while there are no Trails; no Trail while there is a draft.
        if old.is_draft and (private.suspension_has_trails(old.sled_id) or exists (
          select 1 from public.suspension_revisions r
          where r.sled_id = old.sled_id and r.is_draft and r.deleted_at is null and r.id <> old.id
        )) then
          raise exception 'This snowmobile already has its setup. The draft can''t be restored.' using errcode = '23514', hint = 'draft_not_allowed';
        end if;
        if not old.is_draft and exists (
          select 1 from public.suspension_revisions r
          where r.sled_id = old.sled_id and r.is_draft and r.deleted_at is null
        ) then
          raise exception 'Finish or discard the initial setup first.' using errcode = '23514', hint = 'draft_exists';
        end if;
      end if;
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

  -- Migration 15: a draft only while there are no Trails; no Trail while there is a draft.
  if new.is_draft then
    if private.suspension_has_trails(new.sled_id) then
      raise exception 'This snowmobile already has Trails. Save adjustments instead.' using errcode = '23514', hint = 'has_trails';
    end if;
  elsif exists (select 1 from public.suspension_revisions r
                where r.sled_id = new.sled_id and r.is_draft and r.deleted_at is null) then
    raise exception 'Finish or discard the initial setup first.' using errcode = '23514', hint = 'draft_exists';
  end if;

  new.setting_values := private.suspension_snapshot(new.sled_id, new.setting_values);
  return new;
end;
$$;

-- Numbers: the next one when a Trail is saved or a draft is finalized. Only
-- setups that aren't deleted count, so a new setup starts again at Trail 1;
-- deleted Trails of a live setup keep their numbers, and a number is never
-- given again even once its Trail is permanently removed (each setup's
-- highest number given is kept in private.suspension_setup_numbers).
create or replace function private.tg_suspension_revisions_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state record;
begin
  if tg_op = 'UPDATE' and not (old.is_draft and not new.is_draft) then
    return new;
  end if;
  if tg_op = 'INSERT' and new.is_draft then
    new.config_number := null;
  else
    perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || new.sled_id::text, 0));
    new.config_number := greatest(
      (select max(r.config_number) from public.suspension_revisions r
       join public.suspension_setups s on s.id = r.setup_id and s.deleted_at is null
       where r.sled_id = new.sled_id),
      (select max(n.last_number) from private.suspension_setup_numbers n
       join public.suspension_setups s on s.id = n.setup_id and s.deleted_at is null
       where s.sled_id = new.sled_id),
      0) + 1;
    insert into private.suspension_setup_numbers (setup_id, last_number) values (new.setup_id, new.config_number)
    on conflict (setup_id) do update set last_number = greatest(private.suspension_setup_numbers.last_number, excluded.last_number);
  end if;
  if tg_op = 'INSERT' and new.ski_model is null and new.carbide_length is null then
    select st.ski_model, st.carbide_length into v_state from public.sled_suspension_state st where st.sled_id = new.sled_id;
    if found then
      new.ski_model := v_state.ski_model;
      new.carbide_length := v_state.carbide_length;
    end if;
  end if;
  return new;
end;
$$;

drop trigger number on public.suspension_revisions;
create trigger number before insert or update of is_draft on public.suspension_revisions
  for each row execute function private.tg_suspension_revisions_number();

-- One Trail deleted or restored on its own: its ride evaluations and photos
-- follow (same timestamp, so a restore brings back exactly what went with it).
-- With a whole setup, Migration 7's setup cascade then finds nothing left.
-- Measurement photos follow through Migration 10's cascade.
create function private.tg_suspension_revisions_cascade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    update public.suspension_feedback set deleted_at = new.deleted_at where revision_id = new.id and deleted_at is null;
    update public.suspension_photos set deleted_at = new.deleted_at where revision_id = new.id and deleted_at is null;
  elsif old.deleted_at is not null and new.deleted_at is null then
    update public.suspension_feedback set deleted_at = null where revision_id = new.id and deleted_at = old.deleted_at;
    update public.suspension_photos set deleted_at = null where revision_id = new.id and deleted_at = old.deleted_at;
  end if;
  return null;
end;
$$;

revoke all on function private.tg_suspension_revisions_cascade() from public, anon, authenticated;

create trigger cascade_trail after update of deleted_at on public.suspension_revisions
  for each row execute function private.tg_suspension_revisions_cascade();

-- Ride evaluations: never on a draft (Migration 7's check otherwise unchanged).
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
  select r.sled_id, r.deleted_at, r.is_draft into v_revision from public.suspension_revisions r where r.id = new.revision_id;
  if not found then
    raise exception 'Revision not found.' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' then
    new.sled_id := v_revision.sled_id;
    if v_revision.deleted_at is not null then
      raise exception 'Restore this setup before adding feedback.' using errcode = '42501';
    end if;
    if v_revision.is_draft then
      raise exception 'Finalize the initial setup before adding ride evaluations.' using errcode = '23514', hint = 'draft';
    end if;
  end if;
  if new.ridden_on > current_date + 1
     and (tg_op = 'INSERT' or new.ridden_on is distinct from old.ridden_on) then
    raise exception 'The ride date cannot be in the future.' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Setups: restoring a deleted setup
-- -----------------------------------------------------------------------------
-- Decision 2: a setup replaced after "Delete suspension setup" can't come back
-- while the newer one has Trails or a draft; and nothing comes back if its
-- numbers clash with current Trails or a draft exists. (Snowmobiles from
-- before Quick Tune with several setups still restore one of them as before.)
create function private.tg_suspension_setups_restore_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is not null and new.deleted_at is null then
    perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || old.sled_id::text, 0));
    if exists (
      select 1 from public.suspension_setups os
      join public.suspension_revisions o on o.setup_id = os.id and o.deleted_at is null
      where os.sled_id = old.sled_id and os.id <> old.id and os.deleted_at is null and os.created_at > old.deleted_at
    ) or exists (
      select 1 from public.suspension_revisions r
      join public.suspension_revisions o on o.sled_id = r.sled_id and o.config_number = r.config_number and o.setup_id <> r.setup_id
      join public.suspension_setups os on os.id = o.setup_id and os.deleted_at is null
      where r.setup_id = old.id and r.deleted_at = old.deleted_at
    ) then
      raise exception 'This snowmobile has a newer suspension setup. Delete it before restoring this one.'
        using errcode = '23514', hint = 'setup_conflict';
    end if;
    if exists (select 1 from public.suspension_revisions r
               where r.sled_id = old.sled_id and r.is_draft and r.deleted_at is null and r.setup_id <> old.id) then
      raise exception 'Finish or discard the initial setup first.' using errcode = '23514', hint = 'draft_exists';
    end if;
  end if;
  return new;
end;
$$;

-- After a restore: if no Trail is active, the setup's newest Trail becomes
-- active (the installed skis and carbides are not changed).
create function private.tg_suspension_setups_restore_active()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_newest uuid;
begin
  if old.deleted_at is not null and new.deleted_at is null
     and not exists (select 1 from public.sled_suspension_state st
                     where st.sled_id = new.sled_id and st.active_revision_id is not null) then
    select r.id into v_newest from public.suspension_revisions r
    where r.setup_id = new.id and r.deleted_at is null and not r.is_draft
    order by r.config_number desc limit 1;
    if v_newest is not null then
      insert into public.sled_suspension_state (sled_id, active_revision_id)
      values (new.sled_id, v_newest)
      on conflict (sled_id) do update set active_revision_id = excluded.active_revision_id;
    end if;
  end if;
  return null;
end;
$$;

revoke all on function
  private.tg_suspension_setups_restore_check(),
  private.tg_suspension_setups_restore_active()
from public, anon, authenticated;

create trigger restore_check before update of deleted_at on public.suspension_setups
  for each row execute function private.tg_suspension_setups_restore_check();
-- Named to run after Migration 7's "cascade_history" (which restores the Trails).
create trigger restore_active after update of deleted_at on public.suspension_setups
  for each row execute function private.tg_suspension_setups_restore_active();

-- -----------------------------------------------------------------------------
-- 5. Functions. SECURITY DEFINER where mechanics may act but may not write the
--    row or the state directly (as Migration 9); each checks auth.uid() and
--    the snowmobile permission first, and every trigger still runs.
-- -----------------------------------------------------------------------------

-- Save the initial setup's progress: creates the draft (only while the
-- snowmobile has no Trails) or updates it in place. Never creates a Trail.
-- p_changes: setting -> value, merged into the draft (null or "" clears).
-- p_note: null keeps, "" clears. Mileage and hours: null keeps.
-- p_ski_model / p_carbide_length: null keeps; also the installed equipment.
-- p_version: the draft's version as last read (null when creating); a stale
-- version is refused, so two devices never overwrite each other.
-- Owners, editors and mechanics.
create function public.save_suspension_draft(
  p_sled_id uuid,
  p_changes jsonb default '{}'::jsonb,
  p_ski_model text default null,
  p_carbide_length text default null,
  p_note text default null,
  p_odometer_mi numeric default null,
  p_engine_hours numeric default null,
  p_version integer default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_draft record;
  v_setup uuid;
  v_values jsonb;
  v_key text;
  v_setting record;
  v_id uuid;
  v_version integer;
begin
  if v_uid is null then
    raise exception 'Sign in to record suspension changes.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.sleds s where s.id = p_sled_id) or not private.has_sled_permission(p_sled_id, 'add_records') then
    raise exception 'You do not have permission to change this snowmobile''s suspension.' using errcode = '42501';
  end if;
  if p_changes is null then
    p_changes := '{}'::jsonb;
  end if;
  if jsonb_typeof(p_changes) <> 'object' then
    raise exception 'Changes must be an object.' using errcode = '22023';
  end if;
  if p_ski_model is not null and p_ski_model not in ('ca_pro_xpt', 'ca_pro_xcs') then
    raise exception 'Choose a ski model.' using errcode = '22023';
  end if;
  if p_carbide_length is not null and p_carbide_length not in ('6', '7.5', '9') then
    raise exception 'Choose a carbide length.' using errcode = '22023';
  end if;
  -- Turns only settings have no value to enter (turns are physical adjustments, after Trail 1).
  for v_key in select key from jsonb_each(p_changes) loop
    select st.name, st.input_methods into v_setting from public.suspension_settings st
    where st.id::text = v_key and st.sled_id = p_sled_id and st.deleted_at is null;
    if found and v_setting.input_methods = 'turns' then
      raise exception '% is adjusted in turns.', v_setting.name using errcode = '22023';
    end if;
  end loop;

  perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || p_sled_id::text, 0));

  select r.id, r.version, r.setting_values, r.note, r.odometer_mi, r.engine_hours, r.ski_model, r.carbide_length
  into v_draft
  from public.suspension_revisions r where r.sled_id = p_sled_id and r.is_draft and r.deleted_at is null;

  if not found then
    if p_version is not null then
      raise exception 'The initial setup was changed elsewhere. Reload it and try again.' using errcode = 'PT409', hint = 'version_conflict';
    end if;
    if private.suspension_has_trails(p_sled_id) then
      raise exception 'This snowmobile already has Trails. Save adjustments instead.' using errcode = '23514', hint = 'has_trails';
    end if;
    select s.id into v_setup from public.suspension_setups s
    where s.sled_id = p_sled_id and s.deleted_at is null
    order by s.is_active desc, s.created_at desc limit 1;
    if v_setup is null then
      insert into public.suspension_setups (sled_id, name) values (p_sled_id, 'Trail') returning id into v_setup;
    end if;
    select coalesce(jsonb_object_agg(key, to_jsonb(btrim(value #>> '{}'))), '{}'::jsonb) into v_values
    from jsonb_each(p_changes) where jsonb_typeof(value) in ('string', 'number') and btrim(value #>> '{}') <> '';
    insert into public.suspension_revisions (
      setup_id, sled_id, revision_number, is_draft, setting_values, note, odometer_mi, engine_hours, ski_model, carbide_length
    ) values (
      v_setup, p_sled_id, 1, true, v_values, nullif(btrim(p_note), ''), p_odometer_mi, p_engine_hours,
      p_ski_model, p_carbide_length
    ) returning id, version into v_id, v_version;
  else
    if p_version is distinct from v_draft.version then
      raise exception 'The initial setup was changed elsewhere. Reload it and try again.' using errcode = 'PT409', hint = 'version_conflict';
    end if;
    select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into v_values
    from (
      select key as k, value as v from jsonb_each(private.suspension_current_values(v_draft.setting_values, p_sled_id))
      where not p_changes ? key
      union all
      select key, to_jsonb(btrim(value #>> '{}')) from jsonb_each(p_changes)
      where jsonb_typeof(value) in ('string', 'number') and btrim(value #>> '{}') <> ''
    ) merged;
    update public.suspension_revisions r
    set setting_values = v_values,
        note = case when p_note is null then r.note else nullif(btrim(p_note), '') end,
        odometer_mi = coalesce(p_odometer_mi, r.odometer_mi),
        engine_hours = coalesce(p_engine_hours, r.engine_hours),
        ski_model = coalesce(p_ski_model, r.ski_model),
        carbide_length = coalesce(p_carbide_length, r.carbide_length),
        version = p_version
    where r.id = v_draft.id
    returning r.id, r.version into v_id, v_version;
  end if;

  -- The installed skis and carbides follow what is entered (no Trail is made).
  if p_ski_model is not null or p_carbide_length is not null then
    insert into public.sled_suspension_state (sled_id, ski_model, carbide_length)
    values (p_sled_id, p_ski_model, p_carbide_length)
    on conflict (sled_id) do update
      set ski_model = coalesce(excluded.ski_model, public.sled_suspension_state.ski_model),
          carbide_length = coalesce(excluded.carbide_length, public.sled_suspension_state.carbide_length);
  end if;

  return jsonb_build_object('revision_id', v_id, 'version', v_version, 'created', v_draft.id is null);
end;
$$;

-- Finalize the initial setup: the draft becomes the next Trail (Trail 1 on a
-- new setup) and the active one. Needs p_confirm = true (the app asks first).
-- Owners, editors and mechanics.
create function public.finalize_suspension_draft(p_revision_id uuid, p_version integer, p_confirm boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rev record;
begin
  if auth.uid() is null then
    raise exception 'Sign in to record suspension changes.' using errcode = '42501';
  end if;
  select r.id, r.sled_id, r.is_draft, r.deleted_at, r.version, r.ski_model, r.carbide_length into v_rev
  from public.suspension_revisions r where r.id = p_revision_id;
  if not found or not private.has_sled_permission(v_rev.sled_id, 'add_records') then
    raise exception 'You do not have permission to change this snowmobile''s suspension.' using errcode = '42501';
  end if;
  if not coalesce(p_confirm, false) then
    raise exception 'Confirm that the initial setup is ready to become Trail 1.' using errcode = '22023', hint = 'confirm';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || v_rev.sled_id::text, 0));
  -- Read again under the lock: another device may have just changed it.
  select r.id, r.sled_id, r.is_draft, r.deleted_at, r.version, r.ski_model, r.carbide_length into v_rev
  from public.suspension_revisions r where r.id = p_revision_id;

  if not v_rev.is_draft or v_rev.deleted_at is not null then
    raise exception 'This initial setup was already finalized or discarded. Reload it.' using errcode = 'PT409', hint = 'not_draft';
  end if;
  if p_version is distinct from v_rev.version then
    raise exception 'The initial setup was changed elsewhere. Reload it and try again.' using errcode = 'PT409', hint = 'version_conflict';
  end if;

  update public.suspension_revisions set is_draft = false, version = p_version where id = p_revision_id
  returning config_number into v_rev;

  insert into public.sled_suspension_state (sled_id, active_revision_id)
  values ((select r.sled_id from public.suspension_revisions r where r.id = p_revision_id), p_revision_id)
  on conflict (sled_id) do update set active_revision_id = excluded.active_revision_id;

  return jsonb_build_object('revision_id', p_revision_id, 'config_number', v_rev.config_number);
end;
$$;

-- Delete one Trail (or discard the draft): to Recently Deleted with its ride
-- evaluations and photos. The active Trail needs p_next_active: that Trail is
-- made active first (Migration 9's activation, with its skis and carbides
-- check; p_equipment_installed as there). The last Trail can't be deleted on
-- its own. Owners and editors.
create function public.delete_suspension_trail(
  p_revision_id uuid,
  p_version integer,
  p_next_active_revision_id uuid default null,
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
  v_active uuid;
  v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to delete suspension records.' using errcode = '42501';
  end if;
  select r.id, r.sled_id, r.config_number, r.is_draft, r.deleted_at into v_rev
  from public.suspension_revisions r where r.id = p_revision_id;
  if not found or not private.has_sled_permission(v_rev.sled_id, 'soft_delete_records') then
    raise exception 'Only the owner or an editor can delete Trails.' using errcode = '42501';
  end if;
  if v_rev.deleted_at is not null then
    raise exception 'This Trail is already in Recently Deleted.' using errcode = 'PT409', hint = 'already_deleted';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || v_rev.sled_id::text, 0));
  -- Read again under the lock: another device may have just deleted or changed it.
  select r.id, r.sled_id, r.config_number, r.is_draft, r.deleted_at, r.version into v_rev
  from public.suspension_revisions r where r.id = p_revision_id;
  if v_rev.deleted_at is not null then
    raise exception 'This Trail is already in Recently Deleted.' using errcode = 'PT409', hint = 'already_deleted';
  end if;
  if p_version is distinct from v_rev.version then
    raise exception 'This Trail was changed elsewhere. Reload it and try again.' using errcode = 'PT409', hint = 'version_conflict';
  end if;

  select st.active_revision_id into v_active from public.sled_suspension_state st where st.sled_id = v_rev.sled_id;
  if v_active is not distinct from v_rev.id then
    if p_next_active_revision_id is null then
      raise exception 'Choose which Trail becomes active.' using errcode = '22023', hint = 'choose_next_active';
    end if;
    if p_next_active_revision_id = v_rev.id or not exists (
      select 1 from public.suspension_revisions r
      where r.id = p_next_active_revision_id and r.sled_id = v_rev.sled_id and not r.is_draft and r.deleted_at is null
    ) then
      raise exception 'Choose another Trail of this snowmobile to make active.' using errcode = '22023', hint = 'choose_next_active';
    end if;
    perform public.activate_suspension_configuration(p_next_active_revision_id, p_equipment_installed);
  end if;

  update public.suspension_revisions set deleted_at = now(), version = p_version where id = v_rev.id;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'Only the owner or an editor can delete Trails.' using errcode = '42501';
  end if;

  return jsonb_build_object('revision_id', v_rev.id, 'config_number', v_rev.config_number, 'draft', v_rev.is_draft,
    'active_revision_id', (select st.active_revision_id from public.sled_suspension_state st where st.sled_id = v_rev.sled_id));
end;
$$;

-- Delete the whole suspension setup: every Trail and the draft, with their
-- ride evaluations and photos, to Recently Deleted. The settings list and the
-- installed skis and carbides stay; nothing is active afterwards and the next
-- initial setup starts again at Trail 1. Needs p_confirm = true. Owners and editors.
create function public.delete_suspension_setup(p_sled_id uuid, p_confirm boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_counts jsonb;
  v_setup record;
begin
  if auth.uid() is null then
    raise exception 'Sign in to delete suspension records.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.sleds s where s.id = p_sled_id) or not private.has_sled_permission(p_sled_id, 'soft_delete_records') then
    raise exception 'Only the owner or an editor can delete the suspension setup.' using errcode = '42501';
  end if;
  if not coalesce(p_confirm, false) then
    raise exception 'Confirm that the whole suspension setup should be deleted.' using errcode = '22023', hint = 'confirm';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || p_sled_id::text, 0));

  select jsonb_build_object(
    'trails', count(*) filter (where not r.is_draft),
    'drafts', count(*) filter (where r.is_draft),
    'evaluations', (select count(*) from public.suspension_feedback f
                    join public.suspension_revisions fr on fr.id = f.revision_id
                    join public.suspension_setups fs on fs.id = fr.setup_id and fs.deleted_at is null
                    where f.sled_id = p_sled_id and f.deleted_at is null and fr.deleted_at is null),
    'photos', (select count(*) from public.sled_measurement_photos m
               join public.suspension_revisions mr on mr.id = m.revision_id
               join public.suspension_setups ms on ms.id = mr.setup_id and ms.deleted_at is null
               where m.sled_id = p_sled_id and m.deleted_at is null and mr.deleted_at is null))
  into v_counts
  from public.suspension_revisions r
  join public.suspension_setups s on s.id = r.setup_id and s.deleted_at is null
  where r.sled_id = p_sled_id and r.deleted_at is null;

  if not exists (select 1 from public.suspension_setups s where s.sled_id = p_sled_id and s.deleted_at is null) then
    raise exception 'There is no suspension setup to delete.' using errcode = 'P0002';
  end if;

  -- Nothing is active any more (the installed skis and carbides stay).
  update public.sled_suspension_state set active_revision_id = null where sled_id = p_sled_id and active_revision_id is not null;

  for v_setup in select s.id, s.is_active from public.suspension_setups s where s.sled_id = p_sled_id and s.deleted_at is null loop
    if v_setup.is_active then
      update public.suspension_setups set is_active = false where id = v_setup.id; -- Migration 7: an active setup can't be deleted
    end if;
    update public.suspension_setups set deleted_at = now() where id = v_setup.id;
  end loop;

  return v_counts;
end;
$$;

-- Making a draft active is never possible, and the Trail is read again under
-- the lock (Migration 9's function, plus those two checks).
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
  select r.id, r.sled_id, r.config_number, r.ski_model, r.carbide_length, r.deleted_at, r.is_draft into v_rev
  from public.suspension_revisions r where r.id = p_revision_id;
  if not found or not private.has_sled_permission(v_rev.sled_id, 'view') then
    raise exception 'Configuration not found.' using errcode = 'P0002';
  end if;
  if not private.has_sled_permission(v_rev.sled_id, 'add_records') then
    raise exception 'You do not have permission to change this snowmobile''s suspension.' using errcode = '42501';
  end if;
  if v_rev.deleted_at is not null or v_rev.is_draft then
    raise exception 'Configuration not found.' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sledwerx.suspension_config:' || v_rev.sled_id::text, 0));
  -- Migration 15: read again under the lock (another device may have just deleted it).
  select r.id, r.sled_id, r.config_number, r.ski_model, r.carbide_length, r.deleted_at, r.is_draft into v_rev
  from public.suspension_revisions r where r.id = p_revision_id;
  if v_rev.deleted_at is not null or v_rev.is_draft then
    raise exception 'Configuration not found.' using errcode = 'P0002';
  end if;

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

revoke all on function
  public.save_suspension_draft(uuid, jsonb, text, text, text, numeric, numeric, integer),
  public.finalize_suspension_draft(uuid, integer, boolean),
  public.delete_suspension_trail(uuid, integer, uuid, boolean),
  public.delete_suspension_setup(uuid, boolean)
from public, anon;
grant execute on function
  public.save_suspension_draft(uuid, jsonb, text, text, text, numeric, numeric, integer),
  public.finalize_suspension_draft(uuid, integer, boolean),
  public.delete_suspension_trail(uuid, integer, uuid, boolean),
  public.delete_suspension_setup(uuid, boolean)
to authenticated;
