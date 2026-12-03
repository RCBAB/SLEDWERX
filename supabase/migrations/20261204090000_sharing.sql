-- =============================================================================
-- SledWerx — Migration 19: Sharing (Item 7, Stage 1: database only)
--
-- Adds garage-level sharing beside the existing individual snowmobile sharing
-- (Migration 1), with the same three roles (editor, mechanic, viewer), and
-- the database functions the Sharing & Access screens (Stage 2) will use.
--
-- What changes
--   1. private.sharing_settings: one switch, invitations_enabled, OFF by
--      default. While it is off, nobody can send, resend, reissue (copy link)
--      or accept an invitation, of either kind. Removing access, cancelling
--      invitations, changing roles and leaving always work.
--      (Local development turns it on in supabase/seed.sql; production stays
--      off until activation is approved.)
--   2. public.garage_invitations and public.garage_members (new tables).
--      Owners see their garages' invitations and members; a member sees
--      their own membership rows (revoked ones too, so devices clear cached
--      data). Written only by the functions below.
--   3. Garage members can see the garage itself (new read policy). Garages
--      stay owner-only for every write.
--   4. Effective role. private.sled_role(), private.shared_sled_ids() and
--      private.connected_user_ids() now include garage membership. When
--      someone has both a garage membership and an individual snowmobile
--      share, the HIGHER of the two applies (editor > mechanic > viewer).
--      Every existing policy and function uses these helpers, so garage
--      members get exactly the permissions their role already grants on a
--      shared snowmobile, enforced by the same row-level security.
--   5. Recently Deleted stays owner-only. When a snowmobile is restored,
--      garage members regain access automatically (their membership was never
--      suspended); individual snowmobile shares stay suspended until the owner
--      reactivates them (unchanged).
--   6. Only the owner can add a snowmobile to a garage (now an explicit check;
--      garage members can see the garage but never add, move, delete, restore
--      or transfer snowmobiles — unchanged).
--   7. Invitations of both kinds expire 30 days after they are sent. Resending
--      or generating a new link ("reissue") creates a new invitation with a
--      new token and a new 30 days, and invalidates the previous one.
--   8. Email delivery bookkeeping: email_sent_at / email_failed_at on both
--      invitation tables, set by record_invitation_email().
--   9. Owner-only overviews with emails (garage_sharing_overview,
--      sled_sharing_overview); names-only helpers for everyone else
--      (sled_contributors, my_sled_roles). Emails are never shown to anyone
--      but the owner.
--  10. Audit: garage invitations and memberships are audited under their
--      garage (owner-only 'sharing' category). Tokens are never logged.
--  11. audit_log.actor_role: the permission level the person had at the
--      moment of each change ('owner', 'editor', 'mechanic', 'viewer'),
--      'system' for changes with no signed-in user, 'none' if they had no
--      access. Existing history is NOT back-filled: those rows stay null and
--      are shown as "Not recorded" (previous permissions are never inferred).
--  12. Cleanup registry: the two new tables are registered like their
--      snowmobile counterparts. Cleanup deletion and retention stay OFF.
--
-- No existing data is changed. The rollback is
-- supabase/rollback/20261204090000_rollback.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The invitation switch
-- -----------------------------------------------------------------------------
create table private.sharing_settings (
  id boolean primary key default true check (id),
  invitations_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

comment on table private.sharing_settings is
  'Migration 19: sharing switch (one row). invitations_enabled starts false: no invitation can be sent, resent, reissued or accepted. Removing access, cancelling, changing roles and leaving always work.';

insert into private.sharing_settings default values;
alter table private.sharing_settings enable row level security;
revoke all on private.sharing_settings from public, anon, authenticated;

create function private.sharing_invitations_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.invitations_enabled from private.sharing_settings s where s.id), false);
$$;

create function private.require_sharing_invitations()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.sharing_invitations_enabled() then
    raise exception 'Sharing invitations are not available yet.'
      using errcode = '55000', hint = 'sharing_disabled';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Garage invitations and members
-- -----------------------------------------------------------------------------

-- Pending invitations to a whole garage. Only a SHA-256 hash of the token is
-- stored; the token is returned once, to the owner.
create table public.garage_invitations (
  id uuid primary key default gen_random_uuid(),
  garage_id uuid not null references public.garages (id) on delete cascade,
  email text not null check (
    email = lower(btrim(email))
    and char_length(email) <= 254
    and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  role public.sled_share_role not null,
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  email_sent_at timestamptz,
  email_failed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  check (not (accepted_at is not null and revoked_at is not null))
);

create unique index garage_invitations_one_pending_per_email
  on public.garage_invitations (garage_id, email)
  where accepted_at is null and revoked_at is null;
create index garage_invitations_garage_id_idx on public.garage_invitations (garage_id);

-- Who can use every snowmobile in a garage, and with which role. Active while
-- revoked_at is null. Revoked rows are kept (devices learn about it and clear
-- cached data) and purged 30 days later, like snowmobile shares.
-- Contributions are never tied to a membership: records keep created_by.
create table public.garage_members (
  id uuid primary key default gen_random_uuid(),
  garage_id uuid not null references public.garages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.sled_share_role not null,
  invitation_id uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1
);

create unique index garage_members_one_active_per_user
  on public.garage_members (garage_id, user_id) where revoked_at is null;
create index garage_members_user_id_updated_at_idx on public.garage_members (user_id, updated_at);
create index garage_members_garage_id_idx on public.garage_members (garage_id);

-- Delivery bookkeeping on snowmobile invitations too.
alter table public.sled_invitations
  add column email_sent_at timestamptz,
  add column email_failed_at timestamptz;

-- -----------------------------------------------------------------------------
-- 3. Permission helpers: effective role
-- -----------------------------------------------------------------------------

-- Garages the current user is an active member of (not deleted).
create function private.member_garage_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.garage_id
  from public.garage_members m
  join public.garages g on g.id = m.garage_id
  where m.user_id = (select auth.uid())
    and m.revoked_at is null
    and g.deleted_at is null;
$$;

-- A user's role on a sled through sharing (never 'owner'): the higher of an
-- active individual share and an active garage membership. Null when the sled
-- is in Recently Deleted, or for no access. Internal: not granted to users.
create function private.user_sled_share_role(p_sled_id uuid, p_user_id uuid)
returns public.sled_share_role
language sql
stable
security definer
set search_path = ''
as $$
  select min(x.role)
  from public.sleds s
  cross join lateral (
    select sh.role
    from public.sled_shares sh
    where sh.sled_id = s.id
      and sh.user_id = p_user_id
      and sh.revoked_at is null
      and sh.suspended_at is null
    union all
    select m.role
    from public.garage_members m
    join public.garages g on g.id = m.garage_id
    where m.garage_id = s.garage_id
      and m.user_id = p_user_id
      and m.revoked_at is null
      and g.deleted_at is null
  ) x
  where s.id = p_sled_id
    and s.deleted_at is null
    and s.owner_id is distinct from p_user_id;
$$;

-- Sleds shared with the current user (individually or through a garage),
-- optionally limited to some EFFECTIVE roles. Recently Deleted is excluded.
create or replace function private.shared_sled_ids(p_roles public.sled_share_role[] default null)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select x.sled_id
  from (
    select sh.sled_id, sh.role
    from public.sled_shares sh
    where sh.user_id = (select auth.uid())
      and sh.revoked_at is null
      and sh.suspended_at is null
    union all
    select s.id, m.role
    from public.garage_members m
    join public.garages g on g.id = m.garage_id and g.deleted_at is null
    join public.sleds s on s.garage_id = m.garage_id
    where m.user_id = (select auth.uid())
      and m.revoked_at is null
  ) x
  join public.sleds s on s.id = x.sled_id
  where s.deleted_at is null
    and s.owner_id <> (select auth.uid())
  group by x.sled_id
  having p_roles is null or min(x.role) = any (p_roles);
$$;

-- The current user's role on a sled: 'owner', 'editor', 'mechanic',
-- 'viewer', or null for no access. Sharing roles are the effective role.
create or replace function private.sled_role(p_sled_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.owner_id = (select auth.uid()) then 'owner'
    else private.user_sled_share_role(s.id, (select auth.uid()))::text
  end
  from public.sleds s
  where s.id = p_sled_id;
$$;

-- Users whose display name the current user may see: owners of sleds and
-- garages shared with them, and the people they share their own sleds and
-- garages with. (Display names only; profiles hold no email.)
create or replace function private.connected_user_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.owner_id
  from public.sleds s
  where s.id in (select private.shared_sled_ids())
  union
  select g.owner_id
  from public.garages g
  where g.id in (select private.member_garage_ids())
  union
  select sh.user_id
  from public.sled_shares sh
  join public.sleds s on s.id = sh.sled_id
  where s.owner_id = (select auth.uid())
    and sh.revoked_at is null
  union
  select m.user_id
  from public.garage_members m
  join public.garages g on g.id = m.garage_id
  where g.owner_id = (select auth.uid())
    and m.revoked_at is null;
$$;

revoke all on function
  private.sharing_invitations_enabled(),
  private.require_sharing_invitations(),
  private.member_garage_ids(),
  private.user_sled_share_role(uuid, uuid)
from public, anon, authenticated;
grant execute on function private.member_garage_ids() to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Triggers
-- -----------------------------------------------------------------------------

-- The actor's permission level at the moment of each audited change. Null on
-- every row written before Migration 19 ("Not recorded").
alter table public.audit_log
  add column actor_role text
    check (actor_role in ('owner', 'editor', 'mechanic', 'viewer', 'system', 'none'));

comment on column public.audit_log.actor_role is
  'Migration 19: the actor''s permission level when the change was made (owner, editor, mechanic, viewer; system = no signed-in user; none = no access). Null = not recorded (history written before Migration 19).';

-- Identifying columns of shares, memberships and invitations never change.
-- Explicit per table; an unknown table is an error, not a default.
create or replace function private.tg_sharing_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_column text;
  v_columns text[];
begin
  v_columns := case tg_table_name
    when 'sled_shares' then array['sled_id', 'user_id', 'invitation_id']
    when 'sled_invitations' then array['sled_id', 'email', 'role', 'token_hash', 'expires_at']
    when 'garage_members' then array['garage_id', 'user_id', 'invitation_id']
    when 'garage_invitations' then array['garage_id', 'email', 'role', 'token_hash', 'expires_at']
  end;
  if v_columns is null then
    raise exception 'tg_sharing_guard is not configured for %', tg_table_name;
  end if;
  foreach v_column in array v_columns loop
    if v_new -> v_column is distinct from v_old -> v_column then
      raise exception '% cannot be changed.', v_column using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;

-- Audit: garage invitations and memberships are scoped to their garage, and
-- every row records the actor's permission level at that moment.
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
  v_uid uuid := auth.uid();
  v_role text;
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
  elsif tg_table_name in ('garage_members', 'garage_invitations') then
    v_garage_id := (v_row ->> 'garage_id')::uuid;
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

  -- The actor's permission level at this moment (Migration 19).
  if v_uid is null then
    v_role := 'system';
  elsif v_sled_id is not null then
    v_role := private.sled_role(v_sled_id);
    -- Leaving a snowmobile: the share is already revoked, so record the role
    -- the person held on it.
    if v_role is null and tg_table_name = 'sled_shares' and (v_row ->> 'user_id')::uuid = v_uid then
      v_role := coalesce(v_old ->> 'role', v_new ->> 'role');
    end if;
  elsif v_garage_id is not null then
    if exists (select 1 from public.garages g where g.id = v_garage_id and g.owner_id = v_uid) then
      v_role := 'owner';
    elsif tg_table_name = 'garage_members' and (v_row ->> 'user_id')::uuid = v_uid then
      -- Joining or leaving: the member's own role.
      v_role := coalesce(v_old ->> 'role', v_new ->> 'role');
    else
      select m.role::text into v_role
      from public.garage_members m
      where m.garage_id = v_garage_id and m.user_id = v_uid and m.revoked_at is null;
    end if;
  elsif v_library_owner_id is not null and v_library_owner_id = v_uid then
    v_role := 'owner';
  end if;
  v_role := coalesce(v_role, 'none');

  insert into public.audit_log (
    actor_id, action, category, table_name, record_id, record_created_by,
    garage_id, sled_id, library_owner_id, changed_fields, old_data, new_data, actor_role
  ) values (
    v_uid, lower(tg_op), tg_argv[0], tg_table_name, (v_row ->> 'id')::uuid,
    (v_row ->> 'created_by')::uuid, v_garage_id, v_sled_id, v_library_owner_id,
    v_changed, v_old, v_new, v_role
  );

  return null;
end;
$$;

-- Snowmobiles: only the garage owner can add one (garage members can now see
-- the garage). Otherwise exactly Migration 1's guard.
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
    -- Runs with the caller's RLS: a user sees their own garages and the
    -- garages they are a member of.
    select g.owner_id into v_garage_owner
    from public.garages g
    where g.id = new.garage_id and g.deleted_at is null;

    if v_garage_owner is null then
      raise exception 'Garage not found.' using errcode = '23503';
    end if;
    if v_uid is not null and v_garage_owner <> v_uid then
      raise exception 'Only the owner can add snowmobiles to this garage.' using errcode = '42501';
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

create trigger stamp before insert or update on public.garage_invitations
  for each row execute function private.tg_stamp();
create trigger stamp before insert or update on public.garage_members
  for each row execute function private.tg_stamp();
create trigger guard before update on public.garage_invitations
  for each row execute function private.tg_sharing_guard();
create trigger guard before update on public.garage_members
  for each row execute function private.tg_sharing_guard();
create trigger audit after insert or update on public.garage_invitations
  for each row execute function private.tg_audit('sharing');
create trigger audit after insert or update on public.garage_members
  for each row execute function private.tg_audit('sharing');

-- -----------------------------------------------------------------------------
-- 5. Grants and row-level security
-- -----------------------------------------------------------------------------
revoke all on public.garage_invitations, public.garage_members from public, anon, authenticated;
grant select on public.garage_invitations to authenticated;
grant select on public.garage_members to authenticated;

alter table public.garage_invitations enable row level security;
alter table public.garage_members enable row level security;

create policy "Owners can view invitations for their garages"
  on public.garage_invitations for select to authenticated
  using (garage_id in (select private.owned_garage_ids()));

create policy "Owners and members can view garage memberships"
  on public.garage_members for select to authenticated
  using (
    user_id = (select auth.uid())
    or garage_id in (select private.owned_garage_ids())
  );

create policy "Members can view garages shared with them"
  on public.garages for select to authenticated
  using (id in (select private.member_garage_ids()));

-- -----------------------------------------------------------------------------
-- 6. Invitation functions
-- -----------------------------------------------------------------------------

-- A new random token: 244 random bits from two v4 UUIDs (CSPRNG).
create function private.new_invitation_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

create function private.invitation_lifetime()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '30 days' $$;

revoke all on function private.new_invitation_token(), private.invitation_lifetime()
  from public, anon, authenticated;

-- Snowmobile invitation (Migration 1's function): now behind the switch and
-- always 30 days. p_expires_in_days stays for compatibility; only 30 (or
-- null) is accepted.
create or replace function public.create_sled_invitation(
  p_sled_id uuid,
  p_email text,
  p_role public.sled_share_role,
  p_expires_in_days integer default 30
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
  perform private.require_sharing_invitations();
  if exists (select 1 from public.sleds s where s.id = p_sled_id and s.deleted_at is not null) then
    raise exception 'Restore this snowmobile before sharing it.' using errcode = '42501';
  end if;
  if p_role is null then
    raise exception 'A role is required.' using errcode = '22023';
  end if;
  if coalesce(p_expires_in_days, 30) <> 30 then
    raise exception 'Invitations expire after 30 days.' using errcode = '22023';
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

  v_token := private.new_invitation_token();
  v_expires := now() + private.invitation_lifetime();

  insert into public.sled_invitations (sled_id, email, role, token_hash, expires_at)
  values (p_sled_id, v_email, p_role, sha256(convert_to(v_token, 'UTF8')), v_expires)
  returning id into v_id;

  return query select v_id, v_token, v_expires;
end;
$$;

-- Resend or copy a new link: replaces a pending (or expired, unanswered)
-- snowmobile invitation with a new one (new token, new 30 days, same email
-- and role). The previous link stops working at once.
create function public.reissue_sled_invitation(p_invitation_id uuid)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.sled_invitations%rowtype;
  v_token text;
  v_id uuid;
  v_expires timestamptz;
begin
  select * into v_inv
  from public.sled_invitations i
  where i.id = p_invitation_id and i.accepted_at is null and i.revoked_at is null
  for update;

  if v_inv.id is null or v_uid is null or not private.has_sled_permission(v_inv.sled_id, 'manage_sled') then
    raise exception 'Invitation not found.' using errcode = 'P0002';
  end if;
  perform private.require_sharing_invitations();
  if exists (select 1 from public.sleds s where s.id = v_inv.sled_id and s.deleted_at is not null) then
    raise exception 'Restore this snowmobile before sharing it.' using errcode = '42501';
  end if;

  update public.sled_invitations
  set revoked_at = now(), revoked_by = v_uid
  where id = v_inv.id;

  v_token := private.new_invitation_token();
  v_expires := now() + private.invitation_lifetime();

  insert into public.sled_invitations (sled_id, email, role, token_hash, expires_at)
  values (v_inv.sled_id, v_inv.email, v_inv.role, sha256(convert_to(v_token, 'UTF8')), v_expires)
  returning id into v_id;

  return query select v_id, v_token, v_expires;
end;
$$;

-- Accept a snowmobile invitation (Migration 1's function, now behind the
-- switch). A garage member may also accept an individual invitation; the
-- higher of the two roles then applies.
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
  perform private.require_sharing_invitations();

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

-- Owner invites someone to a whole garage. Returns the one-time token.
create function public.create_garage_invitation(
  p_garage_id uuid,
  p_email text,
  p_role public.sled_share_role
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
  if v_uid is null or not exists (
    select 1 from public.garages g where g.id = p_garage_id and g.owner_id = v_uid
  ) then
    raise exception 'Only the owner can share this garage.' using errcode = '42501';
  end if;
  perform private.require_sharing_invitations();
  if exists (select 1 from public.garages g where g.id = p_garage_id and g.deleted_at is not null) then
    raise exception 'Restore this garage before sharing it.' using errcode = '42501';
  end if;
  if p_role is null then
    raise exception 'A role is required.' using errcode = '22023';
  end if;
  if v_email is null or v_email = '' then
    raise exception 'An email address is required.' using errcode = '22023';
  end if;
  if v_email = (select lower(u.email) from auth.users u where u.id = v_uid) then
    raise exception 'You already own this garage.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.garage_members m
    join auth.users u on u.id = m.user_id
    where m.garage_id = p_garage_id and m.revoked_at is null and lower(u.email) = v_email
  ) then
    raise exception 'This person is already a member of this garage.' using errcode = '23505';
  end if;
  if (
    select count(*) from public.garage_invitations i
    where i.garage_id = p_garage_id and i.accepted_at is null and i.revoked_at is null
      and i.expires_at > now()
  ) >= 25 then
    raise exception 'Too many pending invitations for this garage.' using errcode = '54000';
  end if;

  -- Replace any earlier pending invitation for the same email.
  update public.garage_invitations i
  set revoked_at = now(), revoked_by = v_uid
  where i.garage_id = p_garage_id and i.email = v_email
    and i.accepted_at is null and i.revoked_at is null;

  v_token := private.new_invitation_token();
  v_expires := now() + private.invitation_lifetime();

  insert into public.garage_invitations (garage_id, email, role, token_hash, expires_at)
  values (p_garage_id, v_email, p_role, sha256(convert_to(v_token, 'UTF8')), v_expires)
  returning id into v_id;

  return query select v_id, v_token, v_expires;
end;
$$;

-- Resend or copy a new link for a garage invitation (see
-- reissue_sled_invitation).
create function public.reissue_garage_invitation(p_invitation_id uuid)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.garage_invitations%rowtype;
  v_token text;
  v_id uuid;
  v_expires timestamptz;
begin
  select * into v_inv
  from public.garage_invitations i
  where i.id = p_invitation_id and i.accepted_at is null and i.revoked_at is null
  for update;

  if v_inv.id is null or v_uid is null or not exists (
    select 1 from public.garages g where g.id = v_inv.garage_id and g.owner_id = v_uid
  ) then
    raise exception 'Invitation not found.' using errcode = 'P0002';
  end if;
  perform private.require_sharing_invitations();
  if exists (select 1 from public.garages g where g.id = v_inv.garage_id and g.deleted_at is not null) then
    raise exception 'Restore this garage before sharing it.' using errcode = '42501';
  end if;

  update public.garage_invitations
  set revoked_at = now(), revoked_by = v_uid
  where id = v_inv.id;

  v_token := private.new_invitation_token();
  v_expires := now() + private.invitation_lifetime();

  insert into public.garage_invitations (garage_id, email, role, token_hash, expires_at)
  values (v_inv.garage_id, v_inv.email, v_inv.role, sha256(convert_to(v_token, 'UTF8')), v_expires)
  returning id into v_id;

  return query select v_id, v_token, v_expires;
end;
$$;

-- Cancel a pending garage invitation. Always allowed (even with the switch
-- off).
create function public.revoke_garage_invitation(p_invitation_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_garage_id uuid;
begin
  select i.garage_id into v_garage_id
  from public.garage_invitations i
  join public.garages g on g.id = i.garage_id
  where i.id = p_invitation_id and i.accepted_at is null and i.revoked_at is null
    and g.owner_id = auth.uid();

  if v_garage_id is null then
    raise exception 'Invitation not found.' using errcode = 'P0002';
  end if;

  update public.garage_invitations
  set revoked_at = now(), revoked_by = auth.uid()
  where id = p_invitation_id;
end;
$$;

-- The invited person accepts with the token. Their account email must match
-- the invitation and be confirmed. Errors are deliberately generic.
create function public.accept_garage_invitation(p_token text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.garage_invitations%rowtype;
  v_user_email text;
  v_confirmed timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign in to accept this invitation.' using errcode = '42501';
  end if;
  perform private.require_sharing_invitations();

  select * into v_inv
  from public.garage_invitations i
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
       select 1 from public.garages g
       where g.id = v_inv.garage_id and (g.deleted_at is not null or g.owner_id = v_uid)
     )
  then
    raise exception 'This invitation is invalid or has expired.' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.garage_members m
    where m.garage_id = v_inv.garage_id and m.user_id = v_uid and m.revoked_at is null
  ) then
    raise exception 'You are already a member of this garage.' using errcode = '23505';
  end if;

  insert into public.garage_members (garage_id, user_id, role, invitation_id)
  values (v_inv.garage_id, v_uid, v_inv.role, v_inv.id);

  update public.garage_invitations
  set accepted_at = now(), accepted_by = v_uid
  where id = v_inv.id;

  return v_inv.garage_id;
end;
$$;

-- What an invitation is for, before accepting it. Returns one row for a
-- valid, pending, unexpired invitation of either kind, and nothing otherwise
-- (same answer for wrong, used, cancelled or expired tokens). Names are only
-- returned when the signed-in account's email matches the invitation.
-- Never returns any email address.
create function public.preview_invitation(p_token text)
returns table (
  kind text,
  role public.sled_share_role,
  expires_at timestamptz,
  matches_account boolean,
  email_confirmed boolean,
  target_name text,
  owner_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hash bytea := sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  v_email text;
  v_confirmed timestamptz;
begin
  if v_uid is null then
    return;
  end if;
  select lower(u.email), u.email_confirmed_at into v_email, v_confirmed
  from auth.users u where u.id = v_uid;

  return query
  select 'garage'::text, i.role, i.expires_at, i.email = v_email, v_confirmed is not null,
         case when i.email = v_email then g.name end,
         case when i.email = v_email then p.display_name end
  from public.garage_invitations i
  join public.garages g on g.id = i.garage_id and g.deleted_at is null
  left join public.profiles p on p.id = g.owner_id
  where i.token_hash = v_hash and i.accepted_at is null and i.revoked_at is null
    and i.expires_at > now() and g.owner_id <> v_uid
  union all
  select 'sled'::text, i.role, i.expires_at, i.email = v_email, v_confirmed is not null,
         case when i.email = v_email then
           coalesce(s.nickname || ' — ', '') || s.model_year::text || ' ' || s.make || ' ' || s.model end,
         case when i.email = v_email then p.display_name end
  from public.sled_invitations i
  join public.sleds s on s.id = i.sled_id and s.deleted_at is null
  left join public.profiles p on p.id = s.owner_id
  where i.token_hash = v_hash and i.accepted_at is null and i.revoked_at is null
    and i.expires_at > now() and s.owner_id <> v_uid;
end;
$$;

-- Record whether the invitation email went out (Stage 2 calls this after the
-- email provider answers). Owner only; either kind of invitation.
create function public.record_invitation_email(p_invitation_id uuid, p_sent boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if p_sent is null then
    raise exception 'p_sent is required.' using errcode = '22023';
  end if;

  update public.garage_invitations i
  set email_sent_at = case when p_sent then now() else i.email_sent_at end,
      email_failed_at = case when p_sent then null else now() end
  where i.id = p_invitation_id and i.accepted_at is null and i.revoked_at is null
    and exists (select 1 from public.garages g where g.id = i.garage_id and g.owner_id = v_uid);
  if found then
    return;
  end if;

  update public.sled_invitations i
  set email_sent_at = case when p_sent then now() else i.email_sent_at end,
      email_failed_at = case when p_sent then null else now() end
  where i.id = p_invitation_id and i.accepted_at is null and i.revoked_at is null
    and exists (select 1 from public.sleds s where s.id = i.sled_id and s.owner_id = v_uid);
  if not found then
    raise exception 'Invitation not found.' using errcode = 'P0002';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Membership functions (never behind the switch)
-- -----------------------------------------------------------------------------

-- Owner changes a member's role (up or down).
create function public.update_garage_member_role(p_member_id uuid, p_role public.sled_share_role)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_garage_id uuid;
begin
  select m.garage_id into v_garage_id
  from public.garage_members m
  join public.garages g on g.id = m.garage_id
  where m.id = p_member_id and m.revoked_at is null and g.owner_id = auth.uid();

  if v_garage_id is null then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  if p_role is null then
    raise exception 'A role is required.' using errcode = '22023';
  end if;

  update public.garage_members set role = p_role where id = p_member_id;
end;
$$;

-- The owner removes a member, or a member leaves. Their contributions stay.
create function public.revoke_garage_member(p_member_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_member public.garage_members%rowtype;
begin
  select * into v_member
  from public.garage_members m
  where m.id = p_member_id and m.revoked_at is null;

  if v_member.id is null
     or v_uid is null
     or not (
       v_member.user_id = v_uid
       or exists (select 1 from public.garages g where g.id = v_member.garage_id and g.owner_id = v_uid)
     )
  then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;

  update public.garage_members
  set revoked_at = now(), revoked_by = v_uid
  where id = p_member_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Overviews and names
-- -----------------------------------------------------------------------------

-- Whether invitations can be sent right now (for the screens).
create function public.sharing_invitations_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and private.sharing_invitations_enabled();
$$;

-- The current user's effective role on every snowmobile they can use:
-- 'owner', 'editor', 'mechanic' or 'viewer'. Includes the owner's own
-- snowmobiles in Recently Deleted (shared users never see those).
create function public.my_sled_roles()
returns table (sled_id uuid, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, 'owner'::text from public.sleds s where s.owner_id = (select auth.uid())
  union all
  select s.id, private.user_sled_share_role(s.id, (select auth.uid()))::text
  from public.sleds s
  where s.id in (select private.shared_sled_ids());
$$;

-- Owner only: everyone with access to a garage, and its open invitations.
-- snowmobile_access_role: the highest individual snowmobile share the same
-- person also holds on a snowmobile in this garage (so the screen can warn
-- that removing the membership leaves that access in place).
create function public.garage_sharing_overview(p_garage_id uuid)
returns table (
  entry_kind text,
  id uuid,
  user_id uuid,
  display_name text,
  email text,
  role public.sled_share_role,
  status text,
  since timestamptz,
  expires_at timestamptz,
  email_sent_at timestamptz,
  email_failed_at timestamptz,
  snowmobile_access_count integer,
  snowmobile_access_role public.sled_share_role
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.garages g where g.id = p_garage_id and g.owner_id = auth.uid()) then
    raise exception 'Garage not found.' using errcode = 'P0002';
  end if;

  return query
  select 'member'::text, m.id, m.user_id, p.display_name, u.email::text, m.role,
         'active'::text, m.created_at, null::timestamptz, null::timestamptz, null::timestamptz,
         x.n, x.r
  from public.garage_members m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  cross join lateral (
    select count(*)::integer as n, min(sh.role) as r
    from public.sled_shares sh
    join public.sleds s on s.id = sh.sled_id
    where s.garage_id = m.garage_id and sh.user_id = m.user_id and sh.revoked_at is null
  ) x
  where m.garage_id = p_garage_id and m.revoked_at is null
  union all
  select 'invitation'::text, i.id, null::uuid, null::text, i.email, i.role,
         case when i.expires_at > now() then 'pending' else 'expired' end,
         i.created_at, i.expires_at, i.email_sent_at, i.email_failed_at,
         null::integer, null::public.sled_share_role
  from public.garage_invitations i
  where i.garage_id = p_garage_id and i.accepted_at is null and i.revoked_at is null
  order by 1 desc, 8;
end;
$$;

-- Owner only: everyone with access to one snowmobile — individual shares
-- (active or suspended), garage members (access through the garage), and
-- open invitations — with each person's effective role and the role they
-- hold through the other kind of access.
create function public.sled_sharing_overview(p_sled_id uuid)
returns table (
  entry_kind text,
  id uuid,
  user_id uuid,
  display_name text,
  email text,
  role public.sled_share_role,
  status text,
  since timestamptz,
  expires_at timestamptz,
  email_sent_at timestamptz,
  email_failed_at timestamptz,
  other_access_role public.sled_share_role,
  effective_role public.sled_share_role
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_garage_id uuid;
begin
  select s.garage_id into v_garage_id
  from public.sleds s where s.id = p_sled_id and s.owner_id = auth.uid();
  if v_garage_id is null then
    raise exception 'Snowmobile not found.' using errcode = 'P0002';
  end if;

  return query
  select 'share'::text, sh.id, sh.user_id, p.display_name, u.email::text, sh.role,
         case when sh.suspended_at is null then 'active' else 'suspended' end,
         sh.created_at, null::timestamptz, null::timestamptz, null::timestamptz,
         (select m.role from public.garage_members m
          where m.garage_id = v_garage_id and m.user_id = sh.user_id and m.revoked_at is null),
         private.user_sled_share_role(p_sled_id, sh.user_id)
  from public.sled_shares sh
  join auth.users u on u.id = sh.user_id
  left join public.profiles p on p.id = sh.user_id
  where sh.sled_id = p_sled_id and sh.revoked_at is null
  union all
  select 'garage_member'::text, m.id, m.user_id, p.display_name, u.email::text, m.role,
         'garage'::text, m.created_at, null::timestamptz, null::timestamptz, null::timestamptz,
         (select sh.role from public.sled_shares sh
          where sh.sled_id = p_sled_id and sh.user_id = m.user_id and sh.revoked_at is null
            and sh.suspended_at is null),
         private.user_sled_share_role(p_sled_id, m.user_id)
  from public.garage_members m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.garage_id = v_garage_id and m.revoked_at is null
  union all
  select 'invitation'::text, i.id, null::uuid, null::text, i.email, i.role,
         case when i.expires_at > now() then 'pending' else 'expired' end,
         i.created_at, i.expires_at, i.email_sent_at, i.email_failed_at,
         null::public.sled_share_role, null::public.sled_share_role
  from public.sled_invitations i
  where i.sled_id = p_sled_id and i.accepted_at is null and i.revoked_at is null
  order by 1 desc, 8;
end;
$$;

-- Display names of everyone who has contributed to a snowmobile's history
-- (every audited insert or update on it), plus its owner. Kept after a
-- member leaves; names only, never emails. Anyone who can view the
-- snowmobile may call it. A deleted account's name is null.
create function public.sled_contributors(p_sled_id uuid)
returns table (user_id uuid, display_name text, is_owner boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_sled_permission(p_sled_id, 'view') then
    raise exception 'Snowmobile not found.' using errcode = 'P0002';
  end if;

  return query
  select x.uid, p.display_name, x.uid = s.owner_id
  from public.sleds s
  cross join lateral (
    select s.owner_id as uid
    union
    select a.actor_id from public.audit_log a where a.sled_id = s.id and a.actor_id is not null
  ) x
  left join public.profiles p on p.id = x.uid
  where s.id = p_sled_id;
end;
$$;

revoke all on function
  public.reissue_sled_invitation(uuid),
  public.create_garage_invitation(uuid, text, public.sled_share_role),
  public.reissue_garage_invitation(uuid),
  public.revoke_garage_invitation(uuid),
  public.accept_garage_invitation(text),
  public.preview_invitation(text),
  public.record_invitation_email(uuid, boolean),
  public.update_garage_member_role(uuid, public.sled_share_role),
  public.revoke_garage_member(uuid),
  public.sharing_invitations_enabled(),
  public.my_sled_roles(),
  public.garage_sharing_overview(uuid),
  public.sled_sharing_overview(uuid),
  public.sled_contributors(uuid)
from public, anon;

grant execute on function
  public.reissue_sled_invitation(uuid),
  public.create_garage_invitation(uuid, text, public.sled_share_role),
  public.reissue_garage_invitation(uuid),
  public.revoke_garage_invitation(uuid),
  public.accept_garage_invitation(text),
  public.preview_invitation(text),
  public.record_invitation_email(uuid, boolean),
  public.update_garage_member_role(uuid, public.sled_share_role),
  public.revoke_garage_member(uuid),
  public.sharing_invitations_enabled(),
  public.my_sled_roles(),
  public.garage_sharing_overview(uuid),
  public.sled_sharing_overview(uuid),
  public.sled_contributors(uuid)
to authenticated;

-- -----------------------------------------------------------------------------
-- 9. Cleanup registry (deletion and retention stay OFF)
-- -----------------------------------------------------------------------------
insert into private.cleanup_record_tables (table_name, sort_order, expiry, result_key) values
  ('garage_invitations', 32, 'invitation', 'garage_invitations'),
  ('garage_members',     33, 'share',      'revoked_garage_members');

create trigger cleanup_count_deletes after delete on public.garage_invitations
  referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
create trigger cleanup_count_deletes after delete on public.garage_members
  referencing old table as old_rows for each statement execute function private.tg_cleanup_count_deletes();
