-- Platform acceptance + owner invitation gap closure.
--
-- Platform invitations are accepted by presenting the high-entropy token that
-- was emailed to the invitee. The browser never needs an active platform_users
-- row first, which breaks the old circular dependency. All helpers below are
-- service-role only: tenant sessions and anon callers cannot reach them.
--
-- Tenant staff invitations now accept the owner role as well as every
-- specialist role exposed by the ERP staff UI, with owner-only guards.

-- Platform users may not have updated_at on older databases; the helpers below
-- keep it current where present.
alter table public.platform_users add column if not exists role text;
alter table public.platform_users add column if not exists full_name text;
alter table public.platform_users add column if not exists updated_at timestamptz default now();
update public.platform_users set role = coalesce(role, platform_role) where role is null;
alter table public.platform_users drop constraint if exists platform_users_role_check;
alter table public.platform_users add constraint platform_users_role_check
  check (role in ('super_admin', 'support', 'finance', 'billing', 'engineer', 'read_only'));

-- Invitation roles must match the platform role allow-list used by the apps.
alter table public.platform_invitations drop constraint if exists platform_invitations_role_chk;
alter table public.platform_invitations drop constraint if exists platform_invitations_role_check;
alter table public.platform_invitations add constraint platform_invitations_role_chk
  check (role in ('super_admin', 'support', 'finance', 'billing', 'engineer', 'read_only'));
alter table public.platform_invitations drop constraint if exists platform_invitations_status_chk;
alter table public.platform_invitations drop constraint if exists platform_invitations_status_check;
alter table public.platform_invitations add constraint platform_invitations_status_chk
  check (status in ('pending', 'accepted', 'revoked', 'expired'));

-- ── 1. Tenant invitations: owner + all ERP specialist roles ──────────────────
create or replace function public.invite_staff(p_email text, p_role text, p_branch uuid default null)
returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare
  c profiles;
  v_id uuid;
  v_email text := lower(trim(p_email));
begin
  select * into c from public.profiles where id = auth.uid() and is_approved and not deactivated;
  if not found or c.role_key not in ('owner', 'admin') then
    raise exception 'Only owners and admins can invite staff' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Enter a valid email';
  end if;
  if p_role not in (
    'owner', 'admin', 'branch_manager', 'staff',
    'optometrist', 'sales_executive', 'cashier',
    'inventory_manager', 'lab_technician', 'accountant', 'receptionist'
  ) then
    raise exception 'Invalid role';
  end if;
  -- Only an owner may grant another owner or an admin.
  if c.role_key <> 'owner' and p_role in ('owner', 'admin') then
    raise exception 'Only an owner can invite owners and admins' using errcode = '42501';
  end if;
  -- Every non-admin role (owner included) is branch-bound in the ERP staff UI.
  if p_role <> 'admin' and p_branch is null then
    raise exception 'Choose a branch';
  end if;
  if p_branch is not null and not exists (
    select 1 from public.branches b where b.id = p_branch and b.org_id = c.org_id and b.is_active
  ) then
    raise exception 'Branch not in your organisation';
  end if;

  update public.staff_invitations si
     set revoked_at = now()
   where si.org_id = c.org_id and lower(si.email) = v_email
     and si.accepted_at is null and si.revoked_at is null;

  insert into public.staff_invitations (org_id, email, role_key, branch_id)
  values (c.org_id, v_email, p_role, p_branch)
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.invite_staff(text, text, uuid) from public, anon;
grant execute on function public.invite_staff(text, text, uuid) to authenticated, service_role;

-- Service-role onboarding path (website / platform console). Owner is allowed
-- here too, but only a known org/branch may be supplied.
create or replace function public.invite_org_staff(
  p_org_id uuid,
  p_email text,
  p_role text,
  p_branch_id uuid default null,
  p_invited_by uuid default null
)
returns table (id uuid, email text, role_key text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(p_email));
  v_id uuid;
  v_expires timestamptz;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'A valid email is required';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_org_id) then
    raise exception 'Organisation not found';
  end if;
  if coalesce(p_role, '') = '' or not (p_role = any (array[
    'owner', 'admin', 'branch_manager', 'staff', 'optometrist',
    'sales_executive', 'cashier', 'inventory_manager',
    'lab_technician', 'accountant', 'receptionist'
  ])) then
    raise exception 'Invalid staff role';
  end if;
  if p_branch_id is not null and not exists (
    select 1 from public.branches b where b.id = p_branch_id and b.org_id = p_org_id
  ) then
    raise exception 'Branch does not belong to this organisation';
  end if;

  update public.staff_invitations si
     set revoked_at = now()
   where si.org_id = p_org_id and lower(si.email) = v_email
     and si.accepted_at is null and si.revoked_at is null;

  insert into public.staff_invitations as si
    (org_id, email, role_key, branch_id, invited_by, expires_at)
  values
    (p_org_id, v_email, p_role, p_branch_id, p_invited_by, now() + interval '14 days')
  returning si.id, si.expires_at into v_id, v_expires;

  return query select v_id, v_email, p_role, v_expires;
end $$;

revoke all on function public.invite_org_staff(uuid, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.invite_org_staff(uuid, text, text, uuid, uuid) to service_role;

-- ── 2. Auth identity lookup for server-only platform actions ────────────────
create or replace function public.platform_user_id_by_email(p_email text)
returns uuid
language sql stable security definer set search_path = public as $$
  select u.id
    from auth.users u
   where lower(u.email) = lower(btrim(coalesce(p_email, '')))
   limit 1
$$;

revoke all on function public.platform_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.platform_user_id_by_email(text) to service_role;

-- ── 3. Safe, atomic invitation acceptance ───────────────────────────────────
-- Re-checks the pending token, expiry and the email of the supplied auth user,
-- then links/creates platform_users and marks the invitation accepted. No
-- session or pre-existing platform_users row is required by the caller.
create or replace function public.accept_platform_invitation(p_token text, p_user_id uuid)
returns table (email text, platform_role text, invitation_id uuid)
language plpgsql security definer set search_path = public as $$
declare
  v_token text := btrim(coalesce(p_token, ''));
  v_inv public.platform_invitations%rowtype;
  v_email text;
  v_role text;
  v_matches boolean;
  v_by_email uuid;
  v_by_user uuid;
  v_name text;
begin
  if v_token = '' then
    raise exception 'Invitation token is required';
  end if;
  if p_user_id is null then
    raise exception 'An auth user is required to accept a platform invitation';
  end if;

  select * into v_inv
    from public.platform_invitations
   where token = v_token
   for update;

  if not found then
    raise exception 'Invitation is invalid or expired';
  end if;
  if v_inv.status = 'accepted' then
    raise exception 'Invitation was already accepted';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'Invitation is invalid or expired';
  end if;
  if v_inv.expires_at is null or v_inv.expires_at <= now() then
    update public.platform_invitations set status = 'expired'
     where id = v_inv.id and status = 'pending';
    raise exception 'Invitation is invalid or expired';
  end if;

  v_email := lower(btrim(v_inv.email));
  v_role := lower(btrim(coalesce(v_inv.role, 'support')));
  if v_role not in ('super_admin', 'support', 'finance', 'billing', 'engineer', 'read_only') then
    raise exception 'Invalid platform role';
  end if;

  -- The token is secret, but it must still resolve to the invited email.
  select exists (
    select 1 from auth.users u where u.id = p_user_id and lower(u.email) = v_email
  ) into v_matches;
  if not v_matches then
    raise exception 'Auth account email does not match this invitation' using errcode = '42501';
  end if;

  select id into v_by_email
    from public.platform_users where lower(email) = v_email for update;
  select id into v_by_user
    from public.platform_users where user_id = p_user_id and lower(email) <> v_email for update;
  if v_by_email is not null and v_by_user is not null and v_by_email <> v_by_user then
    raise exception 'Conflicting platform identities for this email';
  end if;

  select nullif(btrim(u.raw_user_meta_data->>'full_name'), '')
    into v_name from auth.users u where u.id = p_user_id;
  v_name := coalesce(v_name, split_part(v_email, '@', 1));

  if v_by_email is not null then
    update public.platform_users
       set user_id = p_user_id, platform_role = v_role, role = v_role,
           full_name = coalesce(full_name, v_name), is_active = true,
           updated_at = now()
     where id = v_by_email;
  elsif exists (select 1 from public.platform_users where user_id = p_user_id) then
    update public.platform_users
       set email = v_email, platform_role = v_role, role = v_role,
           full_name = coalesce(full_name, v_name), is_active = true,
           updated_at = now()
     where user_id = p_user_id;
  else
    insert into public.platform_users (email, user_id, platform_role, role, full_name, is_active)
    values (v_email, p_user_id, v_role, v_role, v_name, true);
  end if;

  update public.platform_invitations
     set status = 'accepted', accepted_at = now()
   where id = v_inv.id;

  insert into public.platform_audit_logs (actor_id, action, target_type, target_id, metadata)
  values (p_user_id, 'platform_invitation.accepted', 'platform_invitation', v_inv.id,
          jsonb_build_object('email', v_email, 'role', v_role));

  return query select v_email, v_role, v_inv.id;
end $$;

revoke all on function public.accept_platform_invitation(text, uuid) from public, anon, authenticated;
grant execute on function public.accept_platform_invitation(text, uuid) to service_role;

-- ── 4. Manual company registration with a real owner invitation ────────────
-- One service-role transaction: org + trial on the chosen plan + first branch
-- + owner invitation (+ owner profile/membership when the auth user exists).
-- A pending owner invitation for the same email is refused so the action is
-- safe to retry without creating duplicate rows.
create or replace function public.provision_company_for_owner(
  p_name text,
  p_owner_email text,
  p_plan_code text,
  p_owner_user uuid default null,
  p_actor uuid default null
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_br uuid;
  v_plan uuid;
  v_days int;
  v_end timestamptz;
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_name text := btrim(coalesce(p_name, ''));
  v_existing uuid;
begin
  if length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'Company name must be 2-120 characters';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'A valid owner email is required';
  end if;

  select id, trial_days into v_plan, v_days
    from public.billing_plans
   where code = p_plan_code and active
   order by display_order
   limit 1;
  if v_plan is null then
    raise exception 'Plan not found';
  end if;

  select id into v_existing
    from public.staff_invitations
   where lower(email) = v_email and role_key = 'owner'
     and accepted_at is null and revoked_at is null
   limit 1;
  if v_existing is not null then
    raise exception 'An owner invitation is already pending for this email';
  end if;

  if p_owner_user is not null and not exists (
    select 1 from auth.users u where u.id = p_owner_user and lower(u.email) = v_email
  ) then
    raise exception 'Owner auth account email does not match the invited email';
  end if;

  insert into public.organizations (name, business_email, created_by)
  values (v_name, v_email, p_actor)
  returning id into v_org;

  v_end := now() + make_interval(days => coalesce(nullif(v_days, 0), 14));
  insert into public.org_subscriptions
    (org_id, plan_id, status, trial_ends_at, current_period_start, current_period_end, auto_renew)
  values
    (v_org, v_plan, 'trialing', v_end, now(), v_end, true);
  insert into public.subscription_events (org_id, event_type, payload, actor_id)
  values (v_org, 'subscription.trial_started',
          jsonb_build_object('plan_id', v_plan, 'trial_days', coalesce(v_days, 14), 'source', 'platform_console'),
          p_actor);
  update public.organizations set trial_ends_at = v_end where id = v_org;

  insert into public.branches (org_id, code, name)
  values (v_org, 'HQ', 'Main Branch')
  returning id into v_br;

  insert into public.staff_invitations
    (org_id, email, role_key, branch_id, invited_by, expires_at)
  values
    (v_org, v_email, 'owner', v_br, p_actor, now() + interval '14 days');

  if p_owner_user is not null then
    if exists (
      select 1 from public.profiles pr
       where pr.id = p_owner_user and pr.org_id is not null and pr.org_id <> v_org
    ) then
      raise exception 'This account already belongs to another organisation';
    end if;

    insert into public.profiles (id, org_id, full_name, role_key, branch_id, is_approved, deactivated)
    values (p_owner_user, v_org, split_part(v_email, '@', 1), 'owner', v_br, true, false)
    on conflict (id) do update
       set org_id = excluded.org_id,
           role_key = 'owner',
           branch_id = excluded.branch_id,
           is_approved = true,
           deactivated = false;

    insert into public.organization_members (org_id, user_id, role)
    values (v_org, p_owner_user, 'owner')
    on conflict (org_id, user_id) do nothing;

    -- Identity link only: a tenant owner does not get platform console access.
    if not exists (select 1 from public.platform_users pu where lower(pu.email) = v_email)
       and not exists (select 1 from public.platform_users pu where pu.user_id = p_owner_user) then
      insert into public.platform_users (email, user_id, platform_role, role, full_name, is_active)
      values (v_email, p_owner_user, 'read_only', 'read_only', split_part(v_email, '@', 1), false);
    end if;
  end if;

  return v_org;
end $$;

revoke all on function public.provision_company_for_owner(text, text, text, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.provision_company_for_owner(text, text, text, uuid, uuid)
  to service_role;
