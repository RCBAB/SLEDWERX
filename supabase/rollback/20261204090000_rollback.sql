-- =============================================================================
-- SledWerx — ROLLBACK for Migration 19
--   20261204090000_sharing.sql
--
-- MANUAL USE ONLY. Read supabase/rollback/README.md first.
--
-- * Removes garage sharing (garage_members, garage_invitations), the sharing
--   switch, the email delivery columns on sled_invitations,
--   audit_log.actor_role (the recorded permission levels) and every function
--   Migration 19 added; puts back the previous definitions of the functions it
--   replaced, copied verbatim from Migrations 1 and 2; removes Migration 19's
--   cleanup registry rows and migration-history entry. All in ONE transaction.
-- * Snowmobile shares and invitations are kept exactly as they are (only the
--   two email delivery columns are dropped). Snowmobile invitations created
--   while Migration 19 was applied keep their 30-day expiry.
-- * REFUSES to run unless confirmed in the same session:
--       set sledwerx.confirm_rollback = '20261204090000';
-- * ALSO REFUSES if any garage membership or garage invitation exists (they
--   would be deleted). To discard them deliberately, additionally run:
--       set sledwerx.rollback_discard_garage_sharing = 'yes';
-- * Lives outside supabase/migrations/ and is never run by the CLI or CI
--   against a real database.
-- =============================================================================
begin;

set local lock_timeout = '10s';

-- 1. Safety checks.
do $$
begin
  if current_setting('sledwerx.confirm_rollback', true) is distinct from '20261204090000' then
    raise exception 'Rollback not confirmed. Run  set sledwerx.confirm_rollback = ''20261204090000'';  first, in the same session. See supabase/rollback/README.md.';
  end if;
  if to_regclass('public.garage_members') is null or to_regclass('public.garage_invitations') is null
     or to_regclass('private.sharing_settings') is null then
    raise exception 'Migration 19 is not applied here. Nothing was changed.';
  end if;
  if (exists (select 1 from public.garage_members) or exists (select 1 from public.garage_invitations))
     and current_setting('sledwerx.rollback_discard_garage_sharing', true) is distinct from 'yes' then
    raise exception 'Garage memberships or invitations exist (% memberships, % invitations) and would be deleted. Nothing was changed. See supabase/rollback/README.md.',
      (select count(*) from public.garage_members), (select count(*) from public.garage_invitations);
  end if;
end $$;

lock table public.garages, public.sleds, public.sled_shares, public.sled_invitations,
  public.garage_members, public.garage_invitations in share row exclusive mode;

-- 2. The previous definitions, verbatim.
-- From supabase/migrations/20261112210000_maintenance_logbook.sql (Migration 2):
create or replace function private.tg_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_sled_id uuid;
  v_garage_id uuid;
  v_library_owner_id uuid;
  v_changed text[];
begin
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old) - 'token_hash';
  end if;
  v_new := to_jsonb(new) - 'token_hash';
  v_row := v_new;

  if tg_table_name = 'garages' then
    v_garage_id := (v_row ->> 'id')::uuid;
  elsif tg_table_name = 'sleds' then
    v_sled_id := (v_row ->> 'id')::uuid;
  elsif v_row ->> 'sled_id' is not null then
    v_sled_id := (v_row ->> 'sled_id')::uuid;
  else
    v_library_owner_id := (v_row ->> 'owner_id')::uuid;
  end if;

  if tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key) into v_changed
    from jsonb_each(v_new) n
    where n.value is distinct from v_old -> n.key
      and n.key not in ('updated_at', 'updated_by', 'version');

    if v_changed is null then
      return null;
    end if;
  end if;

  insert into public.audit_log (
    actor_id, action, category, table_name, record_id, record_created_by,
    garage_id, sled_id, library_owner_id, changed_fields, old_data, new_data
  ) values (
    auth.uid(), lower(tg_op), tg_argv[0], tg_table_name, (v_row ->> 'id')::uuid,
    (v_row ->> 'created_by')::uuid, v_garage_id, v_sled_id, v_library_owner_id,
    v_changed, v_old, v_new
  );

  return null;
end;
$$;

-- From supabase/migrations/20261112180000_foundation_garages_sleds_sharing.sql (Migration 1):
create or replace function private.shared_sled_ids(p_roles public.sled_share_role[] default null)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select sh.sled_id
  from public.sled_shares sh
  join public.sleds s on s.id = sh.sled_id
  where sh.user_id = (select auth.uid())
    and sh.revoked_at is null
    and sh.suspended_at is null
    and s.deleted_at is null
    and (p_roles is null or sh.role = any (p_roles));
$$;

create or replace function private.sled_role(p_sled_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.owner_id = (select auth.uid()) then 'owner'
    when s.deleted_at is null then (
      select sh.role::text
      from public.sled_shares sh
      where sh.sled_id = s.id
        and sh.user_id = (select auth.uid())
        and sh.revoked_at is null
        and sh.suspended_at is null
    )
  end
  from public.sleds s
  where s.id = p_sled_id;
$$;

create or replace function private.connected_user_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.owner_id
  from public.sled_shares sh
  join public.sleds s on s.id = sh.sled_id
  where sh.user_id = (select auth.uid())
    and sh.revoked_at is null
    and sh.suspended_at is null
    and s.deleted_at is null
  union
  select sh.user_id
  from public.sled_shares sh
  join public.sleds s on s.id = sh.sled_id
  where s.owner_id = (select auth.uid())
    and sh.revoked_at is null;
$$;

create or replace function private.tg_sharing_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_column text;
begin
  -- Columns that identify who/what a share or invitation is for.
  foreach v_column in array case tg_table_name
    when 'sled_shares' then array['sled_id', 'user_id', 'invitation_id']
    else array['sled_id', 'email', 'role', 'token_hash', 'expires_at']
  end loop
    if v_new -> v_column is distinct from v_old -> v_column then
      raise exception '% cannot be changed.', v_column using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;

create or replace function private.tg_sleds_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_garage_owner uuid;
begin
  if tg_op = 'INSERT' then
    -- Runs with the caller's RLS: a user only sees their own garages.
    select g.owner_id into v_garage_owner
    from public.garages g
    where g.id = new.garage_id and g.deleted_at is null;

    if v_garage_owner is null then
      raise exception 'Garage not found.' using errcode = '23503';
    end if;

    new.owner_id := v_garage_owner;
    new.deleted_at := null;
    new.deleted_by := null;
    return new;
  end if;

  -- Ownership changes only through a dedicated transfer function (future).
  new.owner_id := old.owner_id;

  if old.deleted_at is not null and new.deleted_at is not null and v_uid is not null then
    raise exception 'Restore this snowmobile before editing it.' using errcode = '42501';
  end if;

  if new.garage_id is distinct from old.garage_id then
    if v_uid is not null and v_uid is distinct from old.owner_id then
      raise exception 'Only the owner can move a snowmobile.' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.garages g
      where g.id = new.garage_id and g.owner_id = old.owner_id and g.deleted_at is null
    ) then
      raise exception 'Garage not found.' using errcode = '23503';
    end if;
  end if;

  if new.deleted_at is distinct from old.deleted_at then
    if v_uid is not null and v_uid is distinct from old.owner_id then
      raise exception 'Only the owner can delete or restore a snowmobile.' using errcode = '42501';
    end if;
    if old.deleted_at is null then
      new.deleted_at := now();
      new.deleted_by := v_uid;
    elsif new.deleted_at is null then
      if old.deleted_at < now() - private.recovery_window() then
        raise exception 'This snowmobile is past the 30-day recovery period.' using errcode = '42501';
      end if;
      if exists (
        select 1 from public.garages g where g.id = new.garage_id and g.deleted_at is not null
      ) then
        raise exception 'Restore the garage first, or move the snowmobile to another garage.'
          using errcode = '42501';
      end if;
      new.deleted_by := null;
    else
      new.deleted_at := old.deleted_at;
      new.deleted_by := old.deleted_by;
    end if;
  else
    new.deleted_by := old.deleted_by;
  end if;

  return new;
end;
$$;

create or replace function public.create_sled_invitation(
  p_sled_id uuid,
  p_email text,
  p_role public.sled_share_role,
  p_expires_in_days integer default 7
)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(p_email));
  v_token text;
  v_id uuid;
  v_expires timestamptz;
begin
  if v_uid is null or not private.has_sled_permission(p_sled_id, 'manage_sled') then
    raise exception 'Only the owner can share this snowmobile.' using errcode = '42501';
  end if;
  if exists (select 1 from public.sleds s where s.id = p_sled_id and s.deleted_at is not null) then
    raise exception 'Restore this snowmobile before sharing it.' using errcode = '42501';
  end if;
  if p_role is null then
    raise exception 'A role is required.' using errcode = '22023';
  end if;
  if p_expires_in_days is null or p_expires_in_days not between 1 and 30 then
    raise exception 'Invitations must expire within 1 to 30 days.' using errcode = '22023';
  end if;
  if v_email is null or v_email = '' then
    raise exception 'An email address is required.' using errcode = '22023';
  end if;
  if v_email = (select lower(u.email) from auth.users u where u.id = v_uid) then
    raise exception 'You already own this snowmobile.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.sled_shares sh
    join auth.users u on u.id = sh.user_id
    where sh.sled_id = p_sled_id and sh.revoked_at is null and lower(u.email) = v_email
  ) then
    -- Includes suspended shares: reactivate those instead of re-inviting.
    raise exception 'This person already has access to this snowmobile, or access that can be reactivated.'
      using errcode = '23505';
  end if;
  if (
    select count(*) from public.sled_invitations i
    where i.sled_id = p_sled_id and i.accepted_at is null and i.revoked_at is null
      and i.expires_at > now()
  ) >= 25 then
    raise exception 'Too many pending invitations for this snowmobile.' using errcode = '54000';
  end if;

  -- Replace any earlier pending invitation for the same email.
  update public.sled_invitations i
  set revoked_at = now(), revoked_by = v_uid
  where i.sled_id = p_sled_id and i.email = v_email
    and i.accepted_at is null and i.revoked_at is null;

  -- 244 random bits from two v4 UUIDs (gen_random_uuid uses a CSPRNG).
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => p_expires_in_days);

  insert into public.sled_invitations (sled_id, email, role, token_hash, expires_at)
  values (p_sled_id, v_email, p_role, sha256(convert_to(v_token, 'UTF8')), v_expires)
  returning id into v_id;

  return query select v_id, v_token, v_expires;
end;
$$;

create or replace function public.accept_sled_invitation(p_token text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.sled_invitations%rowtype;
  v_user_email text;
  v_confirmed timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign in to accept this invitation.' using errcode = '42501';
  end if;

  select * into v_inv
  from public.sled_invitations i
  where i.token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'))
  for update;

  select lower(u.email), u.email_confirmed_at into v_user_email, v_confirmed
  from auth.users u where u.id = v_uid;

  if v_inv.id is null
     or v_inv.accepted_at is not null
     or v_inv.revoked_at is not null
     or v_inv.expires_at <= now()
     or v_inv.email is distinct from v_user_email
     or v_confirmed is null
     or exists (
       select 1 from public.sleds s
       where s.id = v_inv.sled_id and (s.deleted_at is not null or s.owner_id = v_uid)
     )
  then
    raise exception 'This invitation is invalid or has expired.' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.sled_shares sh
    where sh.sled_id = v_inv.sled_id and sh.user_id = v_uid and sh.revoked_at is null
  ) then
    raise exception 'You already have access to this snowmobile.' using errcode = '23505';
  end if;

  insert into public.sled_shares (sled_id, user_id, role, invitation_id)
  values (v_inv.sled_id, v_uid, v_inv.role, v_inv.id);

  update public.sled_invitations
  set accepted_at = now(), accepted_by = v_uid
  where id = v_inv.id;

  return v_inv.sled_id;
end;
$$;

-- 3. Garage sharing.
drop policy "Members can view garages shared with them" on public.garages;

delete from private.cleanup_record_tables where table_name in ('garage_invitations', 'garage_members');
delete from public.audit_log where table_name in ('garage_invitations', 'garage_members');

drop table public.garage_members;
drop table public.garage_invitations;

alter table public.sled_invitations
  drop column email_sent_at,
  drop column email_failed_at;

-- The recorded permission levels (tg_audit above no longer writes them).
alter table public.audit_log drop column actor_role;

-- 4. Functions Migration 19 added.
drop function public.reissue_sled_invitation(uuid);
drop function public.create_garage_invitation(uuid, text, public.sled_share_role);
drop function public.reissue_garage_invitation(uuid);
drop function public.revoke_garage_invitation(uuid);
drop function public.accept_garage_invitation(text);
drop function public.preview_invitation(text);
drop function public.record_invitation_email(uuid, boolean);
drop function public.update_garage_member_role(uuid, public.sled_share_role);
drop function public.revoke_garage_member(uuid);
drop function public.sharing_invitations_enabled();
drop function public.my_sled_roles();
drop function public.garage_sharing_overview(uuid);
drop function public.sled_sharing_overview(uuid);
drop function public.sled_contributors(uuid);
drop function private.user_sled_share_role(uuid, uuid);
drop function private.member_garage_ids();
drop function private.require_sharing_invitations();
drop function private.sharing_invitations_enabled();
drop function private.new_invitation_token();
drop function private.invitation_lifetime();

-- 5. The sharing switch.
drop table private.sharing_settings;

-- 6. Migration history.
delete from supabase_migrations.schema_migrations where version = '20261204090000';

-- 7. Verify.
do $$
begin
  if to_regclass('public.garage_members') is not null
     or to_regclass('public.garage_invitations') is not null
     or to_regclass('private.sharing_settings') is not null
     or exists (select 1 from pg_policies where tablename = 'garages' and policyname like 'Members%')
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sled_invitations'
                and column_name in ('email_sent_at', 'email_failed_at'))
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'audit_log'
                and column_name = 'actor_role')
     or exists (select 1 from pg_proc where proname in ('member_garage_ids', 'user_sled_share_role', 'sled_contributors',
                'garage_sharing_overview', 'sled_sharing_overview', 'preview_invitation', 'my_sled_roles'))
     or position('garage_members' in (select prosrc from pg_proc where oid = 'private.sled_role(uuid)'::regprocedure)) > 0
     or position('garage_members' in (select prosrc from pg_proc where oid = 'private.tg_audit()'::regprocedure)) > 0
     or cardinality(private.cleanup_registry_problems()) > 0 then
    raise exception 'Rollback verification failed. Nothing was changed.';
  end if;
  raise notice 'Rollback complete: Migration 19 removed; Migrations 1-18 untouched.';
end $$;

commit;
