-- =============================================================================
-- SledWerx migration 19: maintenance package templates (Item 7a)
--
-- Plan: docs/maintenance-packages-plan.md (approved 2026-12-03).
--
-- * maintenance_package_tasks gains the Maintenance Board's schedule settings
--   (tracks, replacement and inspection schedules, seasons, as needed, Every
--   Mileage Update) with exactly the same checks as maintenance_plans, plus
--   settings_updated_at (set by a trigger). Starting points, pause and notes
--   are not template settings. At most 200 active items per package.
-- * maintenance_plans gains the package link: source_package_id,
--   source_package_task_id, source_settings (the template as last applied or
--   synchronized) and source_synced_at. Only the functions below can set or
--   change them; an ordinary schedule edit keeps them, which is how
--   "customized" is detected. Plain ids, no foreign keys: purging a package
--   never changes a board item (shown as "Package removed").
-- * Owner-only functions (security definer, explicit checks, one
--   transaction each, all or nothing): preview_package_application,
--   apply_maintenance_package, preview_package_sync,
--   sync_maintenance_package, duplicate_maintenance_package,
--   copy_board_to_package. package_link_status (security invoker) gives the
--   board's task details their source and synchronization status.
-- * Every insert and update of a board item still runs the existing triggers
--   (record guard, task usability, date rules, starting-point time, row
--   versions, audit). Due status is calculated by maintenance_board (not
--   changed here), so it follows new settings at once.
-- * Never deletes anything. Existing rows keep their values; new columns get
--   defaults (tracks replacement, nothing scheduled) or stay empty.
-- * Complete Package (save_maintenance_entry), maintenance_board, the cleanup
--   registry, tg_audit and every function the paused sharing work replaces
--   are not changed.
--
-- Rollback (manual only): supabase/rollback/20261205090000_rollback.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Template settings on package items
-- -----------------------------------------------------------------------------
alter table public.maintenance_package_tasks
  add column tracks text not null default 'replacement' check (tracks in ('replacement', 'inspection', 'both')),
  add column interval_mi numeric(8, 1) check (interval_mi > 0),
  add column interval_hours numeric(7, 1) check (interval_hours > 0),
  add column interval_days integer check (interval_days between 1 and 3650),
  add column season_due_month smallint,
  add column season_due_day smallint,
  add column season_kind text check (season_kind in ('season', 'preseason', 'postseason')),
  add column replace_as_needed boolean not null default false,
  add column inspect_interval_mi numeric(8, 1) check (inspect_interval_mi > 0),
  add column inspect_interval_hours numeric(7, 1) check (inspect_interval_hours > 0),
  add column inspect_interval_days integer check (inspect_interval_days between 1 and 3650),
  add column inspect_season_month smallint,
  add column inspect_season_day smallint,
  add column inspect_season_kind text check (inspect_season_kind in ('season', 'preseason', 'postseason')),
  add column inspect_each_reading boolean not null default false,
  add column settings_updated_at timestamptz;

-- The same season checks as maintenance_plans (identical definitions; a test
-- compares them so the two can never drift apart).
alter table public.maintenance_package_tasks
  add constraint maintenance_package_tasks_season_check check (
    (season_due_month is null) = (season_due_day is null)
    and (
      season_due_month is null
      or (
        season_due_month between 1 and 12
        and season_due_day between 1 and 31
        and season_due_day <= extract(day from (make_date(2000, season_due_month, 1) + interval '1 month - 1 day'))
      )
    )
  ),
  add constraint maintenance_package_tasks_inspect_season_check check (
    (inspect_season_month is null) = (inspect_season_day is null)
    and (
      inspect_season_month is null
      or (
        inspect_season_month between 1 and 12
        and inspect_season_day between 1 and 31
        and inspect_season_day <= extract(day from (make_date(2000, inspect_season_month, 1) + interval '1 month - 1 day'))
      )
    )
  );

comment on column public.maintenance_package_tasks.tracks is
  'Migration 19: template setting, as maintenance_plans.tracks. The template settings are copied to a board item when the package is applied or synchronized.';
comment on column public.maintenance_package_tasks.settings_updated_at is
  'Migration 19: when the template settings were last changed (set by a trigger; empty for items not changed since Migration 19).';

-- The template settings of a row (a board item or a package item) as JSON, the
-- form stored in maintenance_plans.source_settings.
create function private.package_template(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'tracks', p_row -> 'tracks',
    'interval_mi', p_row -> 'interval_mi',
    'interval_hours', p_row -> 'interval_hours',
    'interval_days', p_row -> 'interval_days',
    'season_due_month', p_row -> 'season_due_month',
    'season_due_day', p_row -> 'season_due_day',
    'season_kind', p_row -> 'season_kind',
    'replace_as_needed', p_row -> 'replace_as_needed',
    'inspect_interval_mi', p_row -> 'inspect_interval_mi',
    'inspect_interval_hours', p_row -> 'inspect_interval_hours',
    'inspect_interval_days', p_row -> 'inspect_interval_days',
    'inspect_season_month', p_row -> 'inspect_season_month',
    'inspect_season_day', p_row -> 'inspect_season_day',
    'inspect_season_kind', p_row -> 'inspect_season_kind',
    'inspect_each_reading', p_row -> 'inspect_each_reading'
  );
$$;

-- settings_updated_at and the 200-item limit.
-- The limit applies whenever a task becomes active in a package: added, or
-- restored from Recently Deleted (one at a time or with its package). The
-- package row is locked first, so concurrent adds and restores to one package
-- wait for each other and each counts what the previous one committed (two
-- requests at 199 can never both pass). Security definer so the lock and the
-- count never depend on what the caller's row-level security shows; it reads
-- and locks only the package of the row being written.
create function private.tg_package_tasks_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is null and (tg_op = 'INSERT' or old.deleted_at is not null) then
    perform 1 from public.maintenance_packages k where k.id = new.package_id for no key update;
    if (select count(*) from public.maintenance_package_tasks pt
        where pt.package_id = new.package_id and pt.deleted_at is null and pt.id <> new.id) >= 200 then
      raise exception 'A package can hold up to 200 tasks.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'INSERT' then
    new.settings_updated_at := now();
  elsif private.package_template(to_jsonb(new)) is distinct from private.package_template(to_jsonb(old)) then
    new.settings_updated_at := now();
  else
    new.settings_updated_at := old.settings_updated_at;
  end if;
  return new;
end;
$$;

revoke all on function private.package_template(jsonb), private.tg_package_tasks_settings() from public, anon, authenticated;

create trigger settings before insert or update on public.maintenance_package_tasks
  for each row execute function private.tg_package_tasks_settings();

-- -----------------------------------------------------------------------------
-- 2. The package link on board items
-- -----------------------------------------------------------------------------
alter table public.maintenance_plans
  add column source_package_id uuid,
  add column source_package_task_id uuid,
  add column source_settings jsonb,
  add column source_synced_at timestamptz,
  add constraint maintenance_plans_source_check check (
    (source_package_id is null) = (source_package_task_id is null)
    and (source_package_id is null) = (source_settings is null)
    and (source_package_id is null) = (source_synced_at is null)
    and (source_settings is null or jsonb_typeof(source_settings) = 'object')
  );

create index maintenance_plans_source_package_idx on public.maintenance_plans (source_package_id)
  where source_package_id is not null;

comment on column public.maintenance_plans.source_package_id is
  'Migration 19: the package this board item was applied, restored or synchronized from (no foreign key: shown as Package removed once the package is gone). Set only by the package functions.';
comment on column public.maintenance_plans.source_settings is
  'Migration 19: the package template settings as last applied or synchronized. Differs from the item''s own settings = customized on this snowmobile; differs from the package item''s settings = out of date.';

-- Only the package functions (security definer) can set or change the link.
create function private.tg_maintenance_plans_package_link_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and (
       (tg_op = 'INSERT' and num_nonnulls(new.source_package_id, new.source_package_task_id, new.source_settings, new.source_synced_at) > 0)
       or (tg_op = 'UPDATE' and (
             new.source_package_id is distinct from old.source_package_id
             or new.source_package_task_id is distinct from old.source_package_task_id
             or new.source_settings is distinct from old.source_settings
             or new.source_synced_at is distinct from old.source_synced_at))
     ) then
    raise exception 'Package links are set only by applying or synchronizing a package.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.tg_maintenance_plans_package_link_guard() from public, anon, authenticated;

create trigger package_link_guard before insert or update on public.maintenance_plans
  for each row execute function private.tg_maintenance_plans_package_link_guard();

-- -----------------------------------------------------------------------------
-- 3. Shared checks
-- -----------------------------------------------------------------------------
-- The signed-in user's active package (locked for the rest of the transaction,
-- so the package cannot change while it is applied).
create function private.package_require_owner(p_package_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to use maintenance packages.' using errcode = '42501';
  end if;
  perform 1 from public.maintenance_packages p
  where p.id = p_package_id and p.owner_id = auth.uid() and p.deleted_at is null
  for update;
  if not found then
    raise exception 'Package not found.' using errcode = '42501';
  end if;
end;
$$;

-- Every snowmobile must be the signed-in user's own and not in Recently Deleted.
create function private.package_require_sleds(p_sled_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_sled_ids is null or cardinality(p_sled_ids) = 0 then
    raise exception 'Choose at least one snowmobile.' using errcode = '22023';
  end if;
  if cardinality(p_sled_ids) > 50 then
    raise exception 'Choose up to 50 snowmobiles at a time.' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_sled_ids) x(id)
    where x.id is null or not exists (
      select 1 from public.sleds s where s.id = x.id and s.owner_id = auth.uid() and s.deleted_at is null)
  ) then
    raise exception 'Only the owner can apply packages to a snowmobile, and only to snowmobiles not in Recently Deleted.'
      using errcode = '42501';
  end if;
end;
$$;

revoke all on function private.package_require_owner(uuid), private.package_require_sleds(uuid[]) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Preview: what applying the package would do, per snowmobile and task
--    outcome: new | on_board (same task, active) | recently_deleted (same
--    task, restorable) | same_name (a different task with the same name is
--    on the board).
-- -----------------------------------------------------------------------------
create function private.package_preview(p_package_id uuid, p_sled_ids uuid[], p_package_task_ids uuid[])
returns table (
  sled_id uuid,
  package_task_id uuid,
  task_id uuid,
  task_name text,
  item_position integer,
  item_added_at timestamptz,
  item_version integer,
  outcome text,
  proposed_settings jsonb,
  plan_id uuid,
  plan_version integer,
  plan_settings jsonb,
  plan_source_package_id uuid,
  plan_customized boolean,
  deleted_plan_id uuid,
  deleted_plan_version integer,
  deleted_plan_settings jsonb,
  deleted_at timestamptz,
  same_name_plan_id uuid,
  same_name_task_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  with items as (
    select pt.*, t.name as tname
    from public.maintenance_package_tasks pt
    join public.maintenance_tasks t on t.id = pt.task_id and t.deleted_at is null
    where pt.package_id = p_package_id and pt.deleted_at is null
      and (p_package_task_ids is null or pt.id = any (p_package_task_ids))
  )
  select s.id, i.id, i.task_id, i.tname, i.position, i.created_at, i.version,
         case
           when a.id is not null then 'on_board'
           when d.id is not null then 'recently_deleted'
           when n.id is not null then 'same_name'
           else 'new'
         end,
         private.package_template(to_jsonb(i)),
         a.id, a.version, private.package_template(to_jsonb(a)), a.source_package_id,
         case when a.source_settings is not null then private.package_template(to_jsonb(a)) is distinct from a.source_settings end,
         d.id, d.version, private.package_template(to_jsonb(d)), d.deleted_at,
         n.id, n.name
  from unnest(p_sled_ids) s(id)
  cross join items i
  left join lateral (
    select p.* from public.maintenance_plans p
    where p.sled_id = s.id and p.task_id = i.task_id and p.deleted_at is null
  ) a on true
  left join lateral (
    select p.* from public.maintenance_plans p
    where a.id is null and p.sled_id = s.id and p.task_id = i.task_id and p.deleted_at is not null
      and p.deleted_at >= now() - private.recovery_window()
    order by p.deleted_at desc, p.updated_at desc, p.id desc
    limit 1
  ) d on true
  left join lateral (
    select p.id, t.name from public.maintenance_plans p
    join public.maintenance_tasks t on t.id = p.task_id and t.deleted_at is null
    where a.id is null and p.sled_id = s.id and p.deleted_at is null and p.task_id <> i.task_id
      and lower(btrim(t.name)) = lower(btrim(i.tname))
    order by t.name, p.id
    limit 1
  ) n on true
  order by s.id, i.position, i.created_at, i.id;
$$;

revoke all on function private.package_preview(uuid, uuid[], uuid[]) from public, anon, authenticated;

create function public.preview_package_application(p_package_id uuid, p_sled_ids uuid[], p_package_task_ids uuid[] default null)
returns table (
  sled_id uuid, package_task_id uuid, task_id uuid, task_name text, item_position integer, item_added_at timestamptz,
  item_version integer, outcome text, proposed_settings jsonb,
  plan_id uuid, plan_version integer, plan_settings jsonb, plan_source_package_id uuid, plan_customized boolean,
  deleted_plan_id uuid, deleted_plan_version integer, deleted_plan_settings jsonb, deleted_at timestamptz,
  same_name_plan_id uuid, same_name_task_name text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.package_require_owner(p_package_id);
  perform private.package_require_sleds(array(select distinct x from unnest(p_sled_ids) x));
  if p_package_task_ids is not null and cardinality(p_package_task_ids) > 200 then
    raise exception 'Choose up to 200 tasks at a time.' using errcode = '22023';
  end if;
  return query select * from private.package_preview(p_package_id, array(select distinct x from unnest(p_sled_ids) x), p_package_task_ids);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Apply and synchronize: one transaction, all or nothing.
--    p_choices: [{ "sled_id", "package_task_id", "item_version", "action",
--                  "plan_id", "plan_version",
--                  "start": { "replace": {kind, on, mi, hours},
--                             "inspect": {kind, on, mi, hours} } }]
--    action: add | update | restore_previous | restore_package | skip, and
--    (synchronize only) sync, which needs plan_id, plan_version and
--    item_version. item_version (from the preview) is required whenever the
--    package's settings are applied: add, update, restore_package, sync.
--    A choice that no longer matches the board or the package (another
--    device, an editor, a package edit since the preview) refuses the whole
--    request with PT409 / preview_stale; nothing is saved.
-- -----------------------------------------------------------------------------
create function private.package_stale(p_detail text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The board or the package changed since the preview. Review it again.'
    using errcode = 'PT409', hint = 'preview_stale', detail = p_detail;
end;
$$;

revoke all on function private.package_stale(text) from public, anon, authenticated;

create function private.package_apply_choices(p_package_id uuid, p_choices jsonb, p_sync boolean)
returns table (sled_id uuid, added integer, updated integer, restored integer, skipped integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sleds uuid[];
  v_counts jsonb := '{}';
  c jsonb;
  v_action text;
  v_sled uuid;
  v_item public.maintenance_package_tasks;
  v_plan public.maintenance_plans;
  v_tpl jsonb;
  v_r jsonb;
  v_i jsonb;
  v_rkind text;
  v_ikind text;
  v_key text;
begin
  perform private.package_require_owner(p_package_id);
  if p_choices is null or jsonb_typeof(p_choices) <> 'array' or jsonb_array_length(p_choices) = 0 then
    raise exception 'Choose at least one task.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_choices) > 10000 then
    raise exception 'Too many tasks at once.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_choices) x where jsonb_typeof(x) <> 'object' or x ->> 'sled_id' is null
             or x ->> 'action' is null) then
    raise exception 'Each choice needs a snowmobile and an action.' using errcode = '22023';
  end if;
  v_sleds := array(select distinct (x ->> 'sled_id')::uuid from jsonb_array_elements(p_choices) x);
  perform private.package_require_sleds(v_sleds);
  if (select count(distinct coalesce(x ->> 'package_task_id', '')) from jsonb_array_elements(p_choices) x) > 200 then
    raise exception 'Choose up to 200 tasks at a time.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_choices) x
             group by x ->> 'sled_id', coalesce(x ->> 'package_task_id', x ->> 'plan_id') having count(*) > 1) then
    raise exception 'Each task can be chosen once per snowmobile.' using errcode = '22023';
  end if;

  for c in select x from jsonb_array_elements(p_choices) x loop
    v_action := c ->> 'action';
    v_sled := (c ->> 'sled_id')::uuid;
    v_item := null;
    v_plan := null;

    if v_action = 'sync' then
      if not p_sync then
        raise exception 'Unknown choice: %.', v_action using errcode = '22023';
      end if;
      select p.* into v_plan from public.maintenance_plans p
      where p.id = (c ->> 'plan_id')::uuid for update;
      if v_plan.id is null or v_plan.sled_id <> v_sled or v_plan.deleted_at is not null
         or v_plan.source_package_id is distinct from p_package_id
         or v_plan.version is distinct from (c ->> 'plan_version')::integer then
        perform private.package_stale('sync ' || coalesce(c ->> 'plan_id', ''));
      end if;
      select pt.* into v_item from public.maintenance_package_tasks pt
      where pt.id = v_plan.source_package_task_id and pt.package_id = p_package_id and pt.deleted_at is null
      for share;
      if v_item.id is null then
        perform private.package_stale('task no longer in package');
      end if;
      v_action := 'update';
    else
      -- for share: an edit of this package task on another device either
      -- committed before (then its new version is seen here and refused as
      -- stale) or waits until this request has committed. The version
      -- checked and the settings applied are always the same row.
      select pt.* into v_item from public.maintenance_package_tasks pt
      where pt.id = (c ->> 'package_task_id')::uuid and pt.package_id = p_package_id and pt.deleted_at is null
      for share;
      if v_item.id is null then
        perform private.package_stale('package task ' || coalesce(c ->> 'package_task_id', ''));
      end if;
      if v_action in ('update', 'restore_previous', 'restore_package') then
        select p.* into v_plan from public.maintenance_plans p
        where p.id = (c ->> 'plan_id')::uuid for update;
        if v_plan.id is null or v_plan.sled_id <> v_sled or v_plan.task_id <> v_item.task_id
           or v_plan.version is distinct from (c ->> 'plan_version')::integer
           or (v_action = 'update' and v_plan.deleted_at is not null)
           or (v_action <> 'update' and v_plan.deleted_at is null) then
          perform private.package_stale(v_action || ' ' || coalesce(c ->> 'plan_id', ''));
        end if;
      end if;
    end if;

    v_tpl := private.package_template(to_jsonb(v_item));
    if v_action in ('add', 'update', 'restore_package')
       and v_item.version is distinct from (c ->> 'item_version')::integer then
      perform private.package_stale('package task changed');
    end if;

    case v_action
      when 'skip' then
        null;

      when 'add' then
        if exists (select 1 from public.maintenance_plans p
                   where p.sled_id = v_sled and p.task_id = v_item.task_id and p.deleted_at is null) then
          perform private.package_stale('already on the board');
        end if;
        v_r := coalesce(c -> 'start' -> 'replace', '{}');
        v_i := coalesce(c -> 'start' -> 'inspect', '{}');
        v_rkind := coalesce(v_r ->> 'kind', 'unknown');
        v_ikind := coalesce(v_i ->> 'kind', 'unknown');
        if v_rkind not in ('known', 'tracking', 'unknown') or v_ikind not in ('known', 'tracking', 'unknown') then
          raise exception 'A starting point is known, start tracking now, or unknown.' using errcode = '22023';
        end if;
        -- As the board form: only the tracked schedules get a starting point,
        -- and "unknown" (or no values) stores none.
        if v_item.tracks = 'inspection' or v_rkind = 'unknown' then v_r := '{}'; end if;
        if v_item.tracks = 'replacement' or v_ikind = 'unknown' then v_i := '{}'; end if;
        insert into public.maintenance_plans (
          sled_id, task_id,
          tracks, interval_mi, interval_hours, interval_days, season_due_month, season_due_day, season_kind,
          replace_as_needed, inspect_interval_mi, inspect_interval_hours, inspect_interval_days,
          inspect_season_month, inspect_season_day, inspect_season_kind, inspect_each_reading,
          last_done_on, last_done_mi, last_done_hours, replace_baseline_kind,
          inspect_baseline_on, inspect_baseline_mi, inspect_baseline_hours, inspect_baseline_kind,
          source_package_id, source_package_task_id, source_settings, source_synced_at
        ) values (
          v_sled, v_item.task_id,
          v_item.tracks, v_item.interval_mi, v_item.interval_hours, v_item.interval_days, v_item.season_due_month,
          v_item.season_due_day, v_item.season_kind, v_item.replace_as_needed, v_item.inspect_interval_mi,
          v_item.inspect_interval_hours, v_item.inspect_interval_days, v_item.inspect_season_month,
          v_item.inspect_season_day, v_item.inspect_season_kind, v_item.inspect_each_reading,
          (v_r ->> 'on')::date, (v_r ->> 'mi')::numeric, (v_r ->> 'hours')::numeric,
          case when num_nonnulls(v_r ->> 'on', v_r ->> 'mi', v_r ->> 'hours') > 0 then v_rkind end,
          (v_i ->> 'on')::date, (v_i ->> 'mi')::numeric, (v_i ->> 'hours')::numeric,
          case when num_nonnulls(v_i ->> 'on', v_i ->> 'mi', v_i ->> 'hours') > 0 then v_ikind end,
          p_package_id, v_item.id, v_tpl, now()
        );

      when 'update', 'restore_package' then
        -- Schedule settings only: starting points, pause, notes and history stay.
        update public.maintenance_plans p set
          deleted_at = null,
          tracks = v_item.tracks, interval_mi = v_item.interval_mi, interval_hours = v_item.interval_hours,
          interval_days = v_item.interval_days, season_due_month = v_item.season_due_month,
          season_due_day = v_item.season_due_day, season_kind = v_item.season_kind,
          replace_as_needed = v_item.replace_as_needed, inspect_interval_mi = v_item.inspect_interval_mi,
          inspect_interval_hours = v_item.inspect_interval_hours, inspect_interval_days = v_item.inspect_interval_days,
          inspect_season_month = v_item.inspect_season_month, inspect_season_day = v_item.inspect_season_day,
          inspect_season_kind = v_item.inspect_season_kind, inspect_each_reading = v_item.inspect_each_reading,
          source_package_id = p_package_id, source_package_task_id = v_item.id,
          source_settings = v_tpl, source_synced_at = now(),
          version = v_plan.version
        where p.id = v_plan.id;

      when 'restore_previous' then
        update public.maintenance_plans p set
          deleted_at = null,
          source_package_id = p_package_id, source_package_task_id = v_item.id,
          source_settings = v_tpl, source_synced_at = now(),
          version = v_plan.version
        where p.id = v_plan.id;

      else
        raise exception 'Unknown choice: %.', v_action using errcode = '22023';
    end case;

    v_key := v_sled::text || ':' || case v_action
      when 'add' then 'added' when 'update' then 'updated' when 'skip' then 'skipped' else 'restored' end;
    v_counts := jsonb_set(v_counts, array[v_key], to_jsonb(coalesce((v_counts ->> v_key)::integer, 0) + 1));
  end loop;

  return query
  select s.id,
         coalesce((v_counts ->> (s.id::text || ':added'))::integer, 0),
         coalesce((v_counts ->> (s.id::text || ':updated'))::integer, 0),
         coalesce((v_counts ->> (s.id::text || ':restored'))::integer, 0),
         coalesce((v_counts ->> (s.id::text || ':skipped'))::integer, 0)
  from unnest(v_sleds) s(id)
  order by s.id;
exception
  when unique_violation then
    -- Another device added the same task meanwhile.
    raise exception 'The board or the package changed since the preview. Review it again.'
      using errcode = 'PT409', hint = 'preview_stale';
end;
$$;

revoke all on function private.package_apply_choices(uuid, jsonb, boolean) from public, anon, authenticated;

create function public.apply_maintenance_package(p_package_id uuid, p_choices jsonb)
returns table (sled_id uuid, added integer, updated integer, restored integer, skipped integer)
language sql
security definer
set search_path = ''
as $$
  select * from private.package_apply_choices(p_package_id, p_choices, false);
$$;

-- -----------------------------------------------------------------------------
-- 6. Synchronize
--    kind = linked: a board item from this package (status in_sync |
--    out_of_date | not_in_package; customized = changed on this snowmobile).
--    kind = addition: a package task with no active board item from this
--    package on that snowmobile (e.g. added to the package since), with the
--    same outcome and duplicate fields as the apply preview. newly_added: the
--    task was added to the package after that snowmobile was last synchronized.
-- -----------------------------------------------------------------------------
create function public.preview_package_sync(p_package_id uuid, p_sled_ids uuid[] default null)
returns table (
  sled_id uuid, kind text, package_task_id uuid, task_id uuid, task_name text, item_position integer, item_version integer,
  newly_added boolean, status text, customized boolean,
  plan_id uuid, plan_version integer, current_settings jsonb, applied_settings jsonb, proposed_settings jsonb, synced_at timestamptz,
  outcome text, deleted_plan_id uuid, deleted_plan_version integer, deleted_plan_settings jsonb,
  same_name_plan_id uuid, same_name_task_name text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sleds uuid[];
begin
  perform private.package_require_owner(p_package_id);
  if p_sled_ids is null then
    v_sleds := array(
      select distinct p.sled_id from public.maintenance_plans p
      join public.sleds s on s.id = p.sled_id and s.owner_id = auth.uid() and s.deleted_at is null
      where p.source_package_id = p_package_id and p.deleted_at is null);
    if cardinality(v_sleds) = 0 then
      return;
    end if;
  else
    v_sleds := array(select distinct x from unnest(p_sled_ids) x);
  end if;
  perform private.package_require_sleds(v_sleds);

  return query
  with last_sync as (
    select p.sled_id, max(p.source_synced_at) as at from public.maintenance_plans p
    where p.sled_id = any (v_sleds) and p.source_package_id = p_package_id and p.deleted_at is null
    group by p.sled_id
  )
  select p.sled_id, 'linked'::text, p.source_package_task_id, p.task_id, t.name, pt.position, pt.version,
         null::boolean,
         case
           when pt.id is null then 'not_in_package'
           when private.package_template(to_jsonb(pt)) is distinct from p.source_settings then 'out_of_date'
           else 'in_sync'
         end,
         private.package_template(to_jsonb(p)) is distinct from p.source_settings,
         p.id, p.version, private.package_template(to_jsonb(p)), p.source_settings,
         case when pt.id is not null then private.package_template(to_jsonb(pt)) end,
         p.source_synced_at,
         null::text, null::uuid, null::integer, null::jsonb, null::uuid, null::text
  from public.maintenance_plans p
  join public.maintenance_tasks t on t.id = p.task_id
  left join public.maintenance_package_tasks pt
    on pt.id = p.source_package_task_id and pt.package_id = p_package_id and pt.deleted_at is null
  where p.sled_id = any (v_sleds) and p.source_package_id = p_package_id and p.deleted_at is null
  union all
  select v.sled_id, 'addition'::text, v.package_task_id, v.task_id, v.task_name, v.item_position, v.item_version,
         case when ls.at is not null then v.item_added_at > ls.at end,
         'not_on_board'::text, v.plan_customized,
         v.plan_id, v.plan_version, v.plan_settings, null::jsonb, v.proposed_settings, null::timestamptz,
         v.outcome, v.deleted_plan_id, v.deleted_plan_version, v.deleted_plan_settings,
         v.same_name_plan_id, v.same_name_task_name
  from private.package_preview(p_package_id, v_sleds, null) v
  left join last_sync ls on ls.sled_id = v.sled_id
  where not exists (
    select 1 from public.maintenance_plans p
    where p.sled_id = v.sled_id and p.source_package_id = p_package_id
      and p.source_package_task_id = v.package_task_id and p.deleted_at is null
  )
  order by 1, 2 desc, 6, 5;
end;
$$;

create function public.sync_maintenance_package(p_package_id uuid, p_choices jsonb)
returns table (sled_id uuid, added integer, updated integer, restored integer, skipped integer)
language sql
security definer
set search_path = ''
as $$
  select * from private.package_apply_choices(p_package_id, p_choices, true);
$$;

-- -----------------------------------------------------------------------------
-- 7. Duplicate a package; fill a package from a configured board
-- -----------------------------------------------------------------------------
create function public.duplicate_maintenance_package(p_package_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.package_require_owner(p_package_id);
  begin
    insert into public.maintenance_packages (owner_id, name, notes)
    select auth.uid(), btrim(p_name), p.notes from public.maintenance_packages p where p.id = p_package_id
    returning id into v_id;
  exception when unique_violation then
    raise exception 'You already have a package with that name.' using errcode = '23505';
  end;
  insert into public.maintenance_package_tasks (
    package_id, owner_id, task_id, position,
    tracks, interval_mi, interval_hours, interval_days, season_due_month, season_due_day, season_kind,
    replace_as_needed, inspect_interval_mi, inspect_interval_hours, inspect_interval_days,
    inspect_season_month, inspect_season_day, inspect_season_kind, inspect_each_reading
  )
  select v_id, auth.uid(), pt.task_id, pt.position,
         pt.tracks, pt.interval_mi, pt.interval_hours, pt.interval_days, pt.season_due_month, pt.season_due_day, pt.season_kind,
         pt.replace_as_needed, pt.inspect_interval_mi, pt.inspect_interval_hours, pt.inspect_interval_days,
         pt.inspect_season_month, pt.inspect_season_day, pt.inspect_season_kind, pt.inspect_each_reading
  from public.maintenance_package_tasks pt
  join public.maintenance_tasks t on t.id = pt.task_id and t.deleted_at is null
  where pt.package_id = p_package_id and pt.deleted_at is null
  order by pt.position, pt.created_at, pt.id;
  return v_id;
end;
$$;

-- Copies the schedule settings (never starting points, pause or notes) of the
-- chosen board items into the package: updates the package's item for that
-- task, or adds one at the end. Snowmobile-specific tasks can't be in a
-- package and are skipped; items whose settings already match are unchanged.
create function public.copy_board_to_package(p_package_id uuid, p_sled_id uuid, p_plan_ids uuid[])
returns table (added integer, updated integer, unchanged integer, skipped integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.maintenance_plans;
  v_item public.maintenance_package_tasks;
  v_added integer := 0;
  v_updated integer := 0;
  v_unchanged integer := 0;
  v_skipped integer := 0;
  v_position integer;
begin
  perform private.package_require_owner(p_package_id);
  perform private.package_require_sleds(array[p_sled_id]);
  if p_plan_ids is null or cardinality(p_plan_ids) = 0 then
    raise exception 'Choose at least one task.' using errcode = '22023';
  end if;
  if cardinality(p_plan_ids) > 200 then
    raise exception 'Choose up to 200 tasks at a time.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_plan_ids) x(id) where not exists (
               select 1 from public.maintenance_plans p where p.id = x.id and p.sled_id = p_sled_id and p.deleted_at is null)) then
    perform private.package_stale('board item');
  end if;

  for v_plan in
    select p.* from public.maintenance_plans p
    join public.maintenance_tasks t on t.id = p.task_id
    where p.id = any (p_plan_ids)
    order by t.name, p.id
  loop
    if not exists (select 1 from public.maintenance_tasks t
                   where t.id = v_plan.task_id and t.sled_id is null and t.owner_id = auth.uid() and t.deleted_at is null) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    select pt.* into v_item from public.maintenance_package_tasks pt
    where pt.package_id = p_package_id and pt.task_id = v_plan.task_id and pt.deleted_at is null
    for update;
    if v_item.id is not null then
      update public.maintenance_package_tasks pt set
        tracks = v_plan.tracks, interval_mi = v_plan.interval_mi, interval_hours = v_plan.interval_hours,
        interval_days = v_plan.interval_days, season_due_month = v_plan.season_due_month,
        season_due_day = v_plan.season_due_day, season_kind = v_plan.season_kind,
        replace_as_needed = v_plan.replace_as_needed, inspect_interval_mi = v_plan.inspect_interval_mi,
        inspect_interval_hours = v_plan.inspect_interval_hours, inspect_interval_days = v_plan.inspect_interval_days,
        inspect_season_month = v_plan.inspect_season_month, inspect_season_day = v_plan.inspect_season_day,
        inspect_season_kind = v_plan.inspect_season_kind, inspect_each_reading = v_plan.inspect_each_reading,
        version = v_item.version
      where pt.id = v_item.id;
      if private.package_template(to_jsonb(v_item)) is distinct from private.package_template(to_jsonb(v_plan)) then
        v_updated := v_updated + 1;
      else
        v_unchanged := v_unchanged + 1;
      end if;
    else
      select coalesce(max(pt.position) + 1, 0) into v_position
      from public.maintenance_package_tasks pt where pt.package_id = p_package_id and pt.deleted_at is null;
      insert into public.maintenance_package_tasks (
        package_id, owner_id, task_id, position,
        tracks, interval_mi, interval_hours, interval_days, season_due_month, season_due_day, season_kind,
        replace_as_needed, inspect_interval_mi, inspect_interval_hours, inspect_interval_days,
        inspect_season_month, inspect_season_day, inspect_season_kind, inspect_each_reading
      ) values (
        p_package_id, auth.uid(), v_plan.task_id, v_position,
        v_plan.tracks, v_plan.interval_mi, v_plan.interval_hours, v_plan.interval_days, v_plan.season_due_month,
        v_plan.season_due_day, v_plan.season_kind, v_plan.replace_as_needed, v_plan.inspect_interval_mi,
        v_plan.inspect_interval_hours, v_plan.inspect_interval_days, v_plan.inspect_season_month,
        v_plan.inspect_season_day, v_plan.inspect_season_kind, v_plan.inspect_each_reading
      );
      v_added := v_added + 1;
    end if;
    v_item := null;
  end loop;
  return query select v_added, v_updated, v_unchanged, v_skipped;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Board task details: the package link and its status (security invoker:
--    package names and package states are the owner's only; others see that
--    the item came from a package, nothing more).
--    link_status: in_package | not_in_package | package_removed
-- -----------------------------------------------------------------------------
create function public.package_link_status(p_sled_id uuid)
returns table (
  plan_id uuid, package_id uuid, package_name text, package_task_id uuid, synced_at timestamptz,
  customized boolean, out_of_date boolean, link_status text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id,
         case when o.mine then p.source_package_id end,
         case when o.mine then pk.name end,
         case when o.mine then p.source_package_task_id end,
         p.source_synced_at,
         private.package_template(to_jsonb(p)) is distinct from p.source_settings,
         case when o.mine and pt.id is not null and pk.deleted_at is null
              then private.package_template(to_jsonb(pt)) is distinct from p.source_settings end,
         case when not o.mine then null
              when pk.id is null or pk.deleted_at is not null then 'package_removed'
              when pt.id is null then 'not_in_package'
              else 'in_package' end
  from public.maintenance_plans p
  cross join lateral (
    select exists (select 1 from public.sleds s where s.id = p_sled_id and s.owner_id = (select auth.uid())) as mine
  ) o
  left join public.maintenance_packages pk on pk.id = p.source_package_id
  left join public.maintenance_package_tasks pt
    on pt.id = p.source_package_task_id and pt.package_id = p.source_package_id and pt.deleted_at is null
  where p.sled_id = p_sled_id and p.deleted_at is null and p.source_package_id is not null
  order by p.id;
$$;

-- package_template is used inside package_link_status (security invoker):
-- signed-in users may call it (it only reshapes the row they pass in).
grant execute on function private.package_template(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 9. Grants: signed-in users only (each function checks ownership itself).
-- -----------------------------------------------------------------------------
revoke all on function
  public.preview_package_application(uuid, uuid[], uuid[]),
  public.apply_maintenance_package(uuid, jsonb),
  public.preview_package_sync(uuid, uuid[]),
  public.sync_maintenance_package(uuid, jsonb),
  public.duplicate_maintenance_package(uuid, text),
  public.copy_board_to_package(uuid, uuid, uuid[]),
  public.package_link_status(uuid)
from public, anon;

grant execute on function
  public.preview_package_application(uuid, uuid[], uuid[]),
  public.apply_maintenance_package(uuid, jsonb),
  public.preview_package_sync(uuid, uuid[]),
  public.sync_maintenance_package(uuid, jsonb),
  public.duplicate_maintenance_package(uuid, text),
  public.copy_board_to_package(uuid, uuid, uuid[]),
  public.package_link_status(uuid)
to authenticated;
