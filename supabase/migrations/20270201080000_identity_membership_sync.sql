-- Keep ERP profiles and portal organisation memberships in sync.
-- No tenant rows are seeded; the backfill only reconciles existing records.

create or replace function public.sync_profile_to_membership()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
begin
  if new.org_id is null then
    return new;
  end if;

  v_role := case
    when new.role_key = 'owner' then 'owner'
    when new.role_key = 'admin' then 'admin'
    else 'staff'
  end;

  insert into public.organization_members (org_id, user_id, role)
  values (new.org_id, new.id, v_role)
  on conflict (org_id, user_id) do update
     set role = excluded.role, updated_at = now()
   where public.organization_members.role is distinct from excluded.role;

  return new;
end $$;
create or replace function public.sync_membership_to_profile()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_name text;
  v_branch uuid;
begin
  v_role := case
    when new.role = 'owner' then 'owner'
    when new.role = 'admin' then 'admin'
    else 'staff'
  end;

  if exists (select 1 from public.profiles where id = new.user_id and org_id = new.org_id) then
    if tg_op = 'UPDATE'
       and exists (
         select 1 from public.profiles
          where id = new.user_id and org_id = new.org_id
            and role_key in ('owner', 'admin', 'staff')
            and role_key is distinct from v_role
       ) then
      update public.profiles set role_key = v_role
       where id = new.user_id and org_id = new.org_id;
    end if;
    return new;
  end if;

  -- A portal user may belong to several organisations; never overwrite an
  -- existing ERP identity that points at a different organisation.
  if exists (select 1 from public.profiles where id = new.user_id) then
    return new;
  end if;
  select coalesce(
           nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
           split_part(u.email, '@', 1),
           'Member'
         )
    into v_name
    from auth.users u
   where u.id = new.user_id;

  select id into v_branch
    from public.branches
   where org_id = new.org_id and is_active
   order by name
   limit 1;

  insert into public.profiles
    (id, org_id, full_name, role_key, branch_id, is_approved, deactivated)
  values
    (new.user_id, new.org_id, coalesce(v_name, 'Member'), v_role, v_branch, true, false)
  on conflict (id) do nothing;

  return new;
end $$;
drop trigger if exists trg_profile_to_membership on public.profiles;
create trigger trg_profile_to_membership
  after insert or update of org_id, role_key on public.profiles
  for each row execute function public.sync_profile_to_membership();

drop trigger if exists trg_membership_to_profile on public.organization_members;
create trigger trg_membership_to_profile
  after insert or update of org_id, user_id, role on public.organization_members
  for each row execute function public.sync_membership_to_profile();
create or replace function public.reconcile_identity_memberships()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_memberships_added integer := 0;
  v_profiles_added integer := 0;
  v_roles_synced integer := 0;
begin
  with ins as (
    insert into public.organization_members (org_id, user_id, role)
    select p.org_id,
           p.id,
           case when p.role_key = 'owner' then 'owner'
                when p.role_key = 'admin' then 'admin'
                else 'staff' end
      from public.profiles p
     where p.org_id is not null
    on conflict (org_id, user_id) do nothing
    returning 1
  )
  select count(*) into v_memberships_added from ins;
  with ins as (
    insert into public.profiles
      (id, org_id, full_name, role_key, branch_id, is_approved, deactivated)
    select m.user_id,
           m.org_id,
           coalesce(
             nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
             split_part(u.email, '@', 1),
             'Member'
           ),
           case when m.role = 'owner' then 'owner'
                when m.role = 'admin' then 'admin'
                else 'staff' end,
           (select b.id from public.branches b
             where b.org_id = m.org_id and b.is_active
             order by b.name limit 1),
           true,
           false
      from public.organization_members m
      join auth.users u on u.id = m.user_id
     where not exists (select 1 from public.profiles p where p.id = m.user_id)
    on conflict (id) do nothing
    returning 1
  )
  select count(*) into v_profiles_added from ins;
  update public.profiles p
     set role_key = case when m.role = 'owner' then 'owner'
                         when m.role = 'admin' then 'admin'
                         else 'staff' end
    from public.organization_members m
   where p.id = m.user_id
     and p.org_id = m.org_id
     and p.role_key in ('owner', 'admin', 'staff')
     and p.role_key is distinct from case when m.role = 'owner' then 'owner'
                                          when m.role = 'admin' then 'admin'
                                          else 'staff' end;
  get diagnostics v_roles_synced := row_count;

  return jsonb_build_object(
    'memberships_added', v_memberships_added,
    'profiles_added', v_profiles_added,
    'roles_synced', v_roles_synced
  );
end $$;
revoke all on function public.reconcile_identity_memberships() from public, anon, authenticated;
grant execute on function public.reconcile_identity_memberships() to service_role;

comment on function public.sync_profile_to_membership() is 'Ensures every ERP profile has a matching portal membership.';
comment on function public.sync_membership_to_profile() is 'Creates an approved ERP profile for a new portal membership when the user has no profile.';

-- One-time backfill; safe to rerun.
select public.reconcile_identity_memberships();
