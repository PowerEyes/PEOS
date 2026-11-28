-- PowerOS module 07_tenancy_rbac: Tenancy, roles, permissions, branch access, customer-portal lockdown, audit and consent
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 20261122000100_tenancy_rbac.sql, 20261122010000_org_driven_permissions.sql, 20261123000000_tenant_perms_ratelimit.sql, 20261124000000_customer_portal_lockdown.sql, 20261125010000_fix_patient_customer_id.sql, 20261125020000_site_pages.sql, 20261125030000_clinical_website.sql, 20261126000000_branch_read_wide_write_narrow.sql, 20261126010000_fix_place_sale_array_operator.sql, 20261126020000_product_costs.sql, 20261126030000_branch_overview.sql, 20261127000000_fix_rbac_function_signatures.sql, 20261127010000_ops_permissions.sql, 20261128000000_data_driven_workflows.sql, 20261128010000_website_orders_visibility.sql, 20261128110000_offline_sync_queue.sql

-- >>> 20261122000100_tenancy_rbac.sql
-- PowerOS tenancy + RBAC hardening.
-- Roles: owner > admin (company admin) > branch_manager > staff.
-- Customers/prescriptions/catalogue are org-shared; sales, stock, lab, repairs, appointments, finance are branch-scoped.
-- Every privileged mutation goes through a SECURITY DEFINER RPC that checks the caller; direct writes to
-- profiles / assignments / invitations / transfers are revoked. Everything sensitive lands in audit_log.

-- ── 0. Roles & data compatibility ───────────────────────────────────────────────
update profiles set role_key = 'branch_manager' where role_key in ('manager', 'branch-manager');
update profiles set role_key = 'staff' where role_key not in ('owner', 'admin', 'branch_manager', 'staff');
alter table profiles drop constraint if exists profiles_role_key_chk;
alter table profiles add constraint profiles_role_key_chk check (role_key in ('owner', 'admin', 'branch_manager', 'staff'));
alter table profiles add column if not exists branch_reviewed boolean not null default true;
-- Branch scoping would hide everything from approved non-admin staff with no home branch: give them the
-- org's first active branch (admins can reassign in Staff). Reported in the readiness doc.
update profiles p set branch_reviewed = false, branch_id = (select b.id from branches b where b.org_id = p.org_id and b.is_active order by b.code limit 1)
 where p.is_approved and p.branch_id is null and p.org_id is not null and p.role_key in ('branch_manager', 'staff');

-- ── 1. New tables ───────────────────────────────────────────────────────────────
create table if not exists staff_assignments (            -- authorised TEMPORARY access to another branch
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  profile_id uuid not null references profiles(id) on delete cascade,
  branch_id uuid not null references branches(id),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  reason text not null check (length(trim(reason)) > 2),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  revoked_at timestamptz, revoked_by uuid,
  check (ends_at > starts_at and ends_at <= starts_at + interval '90 days'));
create index if not exists idx_assign_profile on staff_assignments (profile_id, branch_id);

create table if not exists staff_invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  email text not null, role_key text not null check (role_key in ('admin', 'branch_manager', 'staff')),
  branch_id uuid references branches(id),
  invited_by uuid default auth.uid(), created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz, accepted_by uuid, revoked_at timestamptz);
create unique index if not exists uq_invite_open on staff_invitations (org_id, lower(email)) where accepted_at is null and revoked_at is null;
-- multi_branch_rbac (applied immediately before this file) created this table with
-- branch_ids uuid[] + accepted_user_id. The invite/claim flow below uses one branch and
-- accepted_by: add the columns and carry existing invitations over. accepted_user_id is
-- kept because org_driven_permissions still writes it from the signup trigger.
alter table staff_invitations add column if not exists branch_id uuid references branches(id);
alter table staff_invitations add column if not exists accepted_by uuid;
do $$ begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'staff_invitations' and column_name = 'branch_ids') then
    update staff_invitations set branch_id = branch_ids[1]
      where branch_id is null and coalesce(array_length(branch_ids, 1), 0) > 0;
  end if;
end $$;

create table if not exists branch_transfers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  from_branch uuid not null references branches(id), to_branch uuid not null references branches(id),
  product_id uuid not null references products(id), qty int not null check (qty > 0),
  status text not null default 'requested' check (status in ('requested', 'in_transit', 'received', 'rejected', 'cancelled')),
  note text, requested_by uuid default auth.uid(), approved_by uuid, received_by uuid,
  created_at timestamptz not null default now(), approved_at timestamptz, received_at timestamptz,
  check (from_branch <> to_branch));
create index if not exists idx_transfers_branches on branch_transfers (from_branch, to_branch, status);

create table if not exists platform_admins (user_id uuid primary key references auth.users(id) on delete cascade); -- service-role managed

-- ── 2. Access helpers ───────────────────────────────────────────────────────────
create or replace function public.current_org() returns uuid language sql stable security definer set search_path = public as
$$ select org_id from profiles where id = auth.uid() and is_approved and not deactivated $$;
create or replace function public.current_role_key() returns text language sql stable security definer set search_path = public as
$$ select role_key from profiles where id = auth.uid() and is_approved and not deactivated $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.current_role_key() in ('owner', 'admin'), false) $$;
create or replace function public.is_manager() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.current_role_key() in ('owner', 'admin', 'branch_manager'), false) $$;
create or replace function public.can_access_branch(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select exists (select 1 from branches br where br.id = b and br.org_id = p.org_id) and (
      p.role_key in ('owner', 'admin') or p.branch_id = b
      or exists (select 1 from staff_assignments a where a.profile_id = p.id and a.branch_id = b
                 and a.revoked_at is null and a.starts_at <= now() and a.ends_at > now()))
    from profiles p where p.id = auth.uid() and p.is_approved and not p.deactivated), false) $$;

-- Defence in depth for SECURITY DEFINER code paths (place_sale, lab advance, …) that bypass RLS:
-- a signed-in user can never write a row of a branch they cannot access. Service role (auth.uid() null) is trusted.
create or replace function public.enforce_branch_write() returns trigger language plpgsql security definer set search_path = public as $$
declare v_b uuid := nullif(to_jsonb(new)->>'branch_id', '')::uuid;
begin
  if auth.uid() is null or v_b is null then return new; end if;
  if not public.can_access_branch(v_b) then raise exception 'Not authorised for this branch' using errcode = '42501'; end if;
  return new;
end $$;

-- ── 3. Branch-scoped, role-aware RLS (replaces org-only policies) ───────────────
do $$
declare
  BR  text := 'org_id = public.current_org() and public.can_access_branch(branch_id)';
  MBR text := 'org_id = public.current_org() and public.can_access_branch(branch_id) and public.is_manager()';
  ORG text := 'org_id = public.current_org()';
  MGR text := 'org_id = public.current_org() and public.is_manager()';
  r record; p record; c text;
begin
  create temp table _pol (tbl text, rd text, ins text, upd text, del text) on commit drop;
  insert into _pol values
    ('sales', BR, BR, BR, null), ('lab_orders', BR, BR, BR, null), ('appointments', BR, BR, BR, null),
    ('repairs', BR, BR, BR, BR || ' and status = ''pending'''), ('eye_examinations', BR, BR, BR, MBR),
    ('stock', BR, MBR, MBR, null), ('stock_movements', BR, BR, null, null), ('credit_notes', BR, BR, BR, null),
    ('cashbook', MBR, null, null, null), ('expenses', MBR, MBR, MBR, null), ('day_closings', MBR, MBR, MBR, null),
    ('purchase_invoices', MBR, MBR, MBR, null), ('gst_periods', MGR, MGR, MGR, null),
    ('suppliers', ORG, MGR, MGR, null), ('products', ORG, MGR, MGR, null), ('brands', ORG, MGR, MGR, null),
    ('lens_packages', ORG, MGR, MGR, null), ('lens_options', ORG, MGR, MGR, null);
  -- child tables follow their parent's (already scoped) visibility
  for r in select * from (values ('sale_lines','sale_id','sales'), ('payments','sale_id','sales'), ('repair_events','repair_id','repairs'),
      ('lab_events','lab_order_id','lab_orders'), ('purchase_items','purchase_id','purchase_invoices'), ('credit_note_lines','credit_note_id','credit_notes')) v(t, fk, par) loop
    c := format('org_id = public.current_org() and exists (select 1 from %I par where par.id = %I)', r.par, r.fk);
    insert into _pol values (r.t, c, c, case when r.t in ('sale_lines','payments','credit_note_lines') then c end, null);
  end loop;

  for r in select * from _pol loop
    continue when to_regclass('public.' || r.tbl) is null;
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = r.tbl
             and (coalesce(qual, '') ilike '%current_org()%' or coalesce(with_check, '') ilike '%current_org()%' or policyname like '%\_rls\_%') loop
      execute format('drop policy %I on %I', p.policyname, r.tbl);
    end loop;
    execute format('alter table %I enable row level security', r.tbl);
    execute format('create policy %I on %I for select to authenticated using (%s)', r.tbl || '_rls_sel', r.tbl, r.rd);
    if r.ins is not null then execute format('create policy %I on %I for insert to authenticated with check (%s)', r.tbl || '_rls_ins', r.tbl, r.ins); end if;
    if r.upd is not null then execute format('create policy %I on %I for update to authenticated using (%s) with check (%s)', r.tbl || '_rls_upd', r.tbl, r.upd, r.upd); end if;
    if r.del is not null then execute format('create policy %I on %I for delete to authenticated using (%s)', r.tbl || '_rls_del', r.tbl, r.del); end if;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = r.tbl and column_name = 'branch_id') then
      execute format('drop trigger if exists trg_branch_guard on %I', r.tbl);
      execute format('create trigger trg_branch_guard before insert or update on %I for each row execute function public.enforce_branch_write()', r.tbl);
    end if;
  end loop;

  -- Open `using (true)` policies found in review.
  if to_regclass('public.coupon_uses') is not null then
    drop policy if exists coupon_uses_staff on coupon_uses;
    create policy coupon_uses_staff on coupon_uses for all to authenticated
      using (exists (select 1 from coupons c where c.id = coupon_id and c.org_id = public.current_org()))
      with check (exists (select 1 from coupons c where c.id = coupon_id and c.org_id = public.current_org()));
  end if;
  if to_regclass('public.cron_runs') is not null then
    drop policy if exists cron_runs_staff on cron_runs;
    create policy cron_runs_staff on cron_runs for select to authenticated using (public.is_admin());
  end if;
end $$;

-- ── 4. New-table RLS: reads scoped, all writes only via RPC ─────────────────────
alter table staff_assignments enable row level security;
alter table staff_invitations enable row level security;
alter table branch_transfers enable row level security;
alter table platform_admins enable row level security;
drop policy if exists assign_sel on staff_assignments;
create policy assign_sel on staff_assignments for select to authenticated
  using (org_id = public.current_org() and (profile_id = auth.uid() or public.is_manager()));
drop policy if exists invite_sel on staff_invitations;
create policy invite_sel on staff_invitations for select to authenticated using (org_id = public.current_org() and public.is_admin());
drop policy if exists transfer_sel on branch_transfers;
create policy transfer_sel on branch_transfers for select to authenticated
  using (org_id = public.current_org() and (public.can_access_branch(from_branch) or public.can_access_branch(to_branch)));
revoke insert, update, delete on profiles, staff_assignments, staff_invitations, branch_transfers, platform_admins from anon, authenticated;
revoke all on platform_admins from anon, authenticated;
revoke insert, update, delete on audit_log from anon, authenticated;

-- ── 5. Audit: permission changes, assignments, invitations, transfers; log is append-only ──
create or replace function public.audit_immutable() returns trigger language plpgsql as $$ begin raise exception 'audit_log is append-only'; end $$;
drop trigger if exists trg_audit_immutable on audit_log;
create trigger trg_audit_immutable before update or delete on audit_log for each row execute function public.audit_immutable();
drop trigger if exists trg_profiles_audit on profiles;
create trigger trg_profiles_audit after insert or delete or update of role_key, branch_id, is_approved, deactivated, org_id on profiles for each row execute function audit_row();
drop trigger if exists trg_assign_audit on staff_assignments;
create trigger trg_assign_audit after insert or update or delete on staff_assignments for each row execute function audit_row();
drop trigger if exists trg_invite_audit on staff_invitations;
create trigger trg_invite_audit after insert or update or delete on staff_invitations for each row execute function audit_row();
drop trigger if exists trg_transfer_audit on branch_transfers;
create trigger trg_transfer_audit after insert or update or delete on branch_transfers for each row execute function audit_row();

-- ── 6. Staff lifecycle RPCs ─────────────────────────────────────────────────────
create or replace function public.admin_update_staff(p_id uuid, p_role text default null, p_branch uuid default null,
    p_set_branch boolean default false, p_deactivated boolean default null) returns void
language plpgsql security definer set search_path = public as $$
declare c profiles; t profiles; v_role text; v_deact boolean;
begin
  select * into c from profiles where id = auth.uid() and is_approved and not deactivated;
  if not found or c.role_key not in ('owner', 'admin') then raise exception 'Only owners and admins can manage staff' using errcode = '42501'; end if;
  select * into t from profiles where id = p_id and org_id = c.org_id for update;
  if not found then raise exception 'Staff member not found'; end if;
  if t.id = c.id and (p_role is not null or p_deactivated is true) then raise exception 'You cannot change your own role or deactivate yourself'; end if;
  if c.role_key <> 'owner' and (t.role_key in ('owner', 'admin') or p_role in ('owner', 'admin')) then
    raise exception 'Only an owner can manage or grant admin/owner access' using errcode = '42501'; end if;
  if p_role is not null and p_role not in ('owner', 'admin', 'branch_manager', 'staff') then raise exception 'Invalid role'; end if;
  v_role := coalesce(p_role, t.role_key); v_deact := coalesce(p_deactivated, t.deactivated);
  if t.role_key = 'owner' and (v_role <> 'owner' or v_deact) and
     not exists (select 1 from profiles o where o.org_id = t.org_id and o.role_key = 'owner' and o.is_approved and not o.deactivated and o.id <> t.id) then
    raise exception 'An organisation must keep at least one active owner'; end if;
  if p_set_branch and p_branch is not null and not exists (select 1 from branches where id = p_branch and org_id = c.org_id) then
    raise exception 'Branch not in your organisation'; end if;
  update profiles set role_key = v_role, deactivated = v_deact, is_approved = not v_deact,
         branch_id = case when p_set_branch then p_branch else branch_id end,
         branch_reviewed = case when p_set_branch then true else branch_reviewed end where id = t.id;
  if v_deact then update staff_assignments set revoked_at = now(), revoked_by = c.id where profile_id = t.id and revoked_at is null; end if;
end $$;

-- The earlier RBAC build exposed invite_staff(text, text, uuid[]); the ERP calls the
-- single-branch form below. Two overloads make the GRANT/REVOKE at the end ambiguous.
drop function if exists public.invite_staff(text, text, uuid[]);
-- Also remove the single-branch version from the earlier tenancy attempt so a
-- partially applied migration cannot leave an ambiguous duplicate signature.
drop function if exists public.invite_staff(text, text, uuid);
create or replace function public.invite_staff(p_email text, p_role text, p_branch uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c profiles; v_id uuid; v_email text := lower(trim(p_email));
begin
  select * into c from profiles where id = auth.uid() and is_approved and not deactivated;
  if not found or c.role_key not in ('owner', 'admin') then raise exception 'Only owners and admins can invite staff' using errcode = '42501'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if p_role not in ('admin', 'branch_manager', 'staff') then raise exception 'Invalid role'; end if;
  if c.role_key <> 'owner' and p_role = 'admin' then raise exception 'Only an owner can invite admins' using errcode = '42501'; end if;
  if p_role in ('branch_manager', 'staff') and p_branch is null then raise exception 'Choose a branch'; end if;
  if p_branch is not null and not exists (select 1 from branches where id = p_branch and org_id = c.org_id and is_active) then raise exception 'Branch not in your organisation'; end if;
  update staff_invitations set revoked_at = now() where org_id = c.org_id and lower(email) = v_email and accepted_at is null and revoked_at is null;
  insert into staff_invitations (org_id, email, role_key, branch_id) values (c.org_id, v_email, p_role, p_branch) returning id into v_id;
  return v_id;
end $$;

create or replace function public.revoke_invitation(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only owners and admins can revoke invitations' using errcode = '42501'; end if;
  update staff_invitations set revoked_at = now() where id = p_id and org_id = public.current_org() and accepted_at is null;
end $$;

-- Called by the signed-in user. Requires a CONFIRMED email equal to the invited address (prevents claiming by typo/squatting).
create or replace function public.claim_invitation() returns boolean language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_email text; v_inv staff_invitations; v_name text;
begin
  if v_uid is null then return false; end if;
  select lower(email), coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''), split_part(email, '@', 1)) into v_email, v_name
    from auth.users where id = v_uid and email_confirmed_at is not null;
  if v_email is null then return false; end if;
  if exists (select 1 from profiles where id = v_uid and org_id is not null) then return false; end if;
  select * into v_inv from staff_invitations where lower(email) = v_email and accepted_at is null and revoked_at is null and expires_at > now()
    order by created_at desc limit 1 for update;
  if not found then return false; end if;
  insert into profiles (id, org_id, full_name, role_key, branch_id, is_approved, deactivated)
    values (v_uid, v_inv.org_id, v_name, v_inv.role_key, v_inv.branch_id, true, false)
  on conflict (id) do update set org_id = excluded.org_id, role_key = excluded.role_key, branch_id = excluded.branch_id, is_approved = true, deactivated = false;
  update staff_invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;
  return true;
end $$;

-- Organisation onboarding: first-run bootstrap (no organisation exists) or an allow-listed platform admin.
create or replace function public.create_organisation(p_name text, p_branch_name text, p_branch_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_org uuid; v_br uuid; v_name text;
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users where id = v_uid and email_confirmed_at is not null) then raise exception 'Confirm your email first'; end if;
  if exists (select 1 from profiles where id = v_uid and org_id is not null and is_approved) then raise exception 'You already belong to an organisation'; end if;
  if exists (select 1 from organizations) and not exists (select 1 from platform_admins where user_id = v_uid) then
    raise exception 'Organisation creation is by invitation only' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 or length(trim(coalesce(p_branch_name, ''))) < 2 or length(trim(coalesce(p_branch_code, ''))) < 1 then raise exception 'Organisation and branch names are required'; end if;
  insert into organizations (name) values (trim(p_name)) returning id into v_org;
  insert into branches (org_id, code, name) values (v_org, upper(trim(p_branch_code)), trim(p_branch_name)) returning id into v_br;
  select coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''), split_part(email, '@', 1)) into v_name from auth.users where id = v_uid;
  insert into profiles (id, org_id, full_name, role_key, branch_id, is_approved, deactivated) values (v_uid, v_org, v_name, 'owner', v_br, true, false)
  on conflict (id) do update set org_id = v_org, role_key = 'owner', branch_id = v_br, is_approved = true, deactivated = false;
  return v_org;
end $$;

-- ── 7. Temporary cross-branch assignments ───────────────────────────────────────
create or replace function public.assign_temp_branch(p_profile uuid, p_branch uuid, p_ends timestamptz, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c profiles; t profiles; v_id uuid;
begin
  select * into c from profiles where id = auth.uid() and is_approved and not deactivated;
  if not found or c.role_key not in ('owner', 'admin', 'branch_manager') then raise exception 'Not authorised to assign staff' using errcode = '42501'; end if;
  select * into t from profiles where id = p_profile and org_id = c.org_id and is_approved and not deactivated;
  if not found then raise exception 'Staff member not found or inactive'; end if;
  if not exists (select 1 from branches where id = p_branch and org_id = c.org_id and is_active) then raise exception 'Branch not in your organisation'; end if;
  if c.role_key = 'branch_manager' and not public.can_access_branch(p_branch) then
    raise exception 'Managers can only bring staff into their own branch' using errcode = '42501'; end if;
  if t.role_key in ('owner', 'admin') then raise exception 'Admins already have access to every branch'; end if;
  insert into staff_assignments (org_id, profile_id, branch_id, ends_at, reason) values (c.org_id, p_profile, p_branch, p_ends, p_reason) returning id into v_id;
  return v_id;
end $$;

create or replace function public.revoke_temp_assignment(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare a staff_assignments;
begin
  select * into a from staff_assignments where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Assignment not found'; end if;
  if not (public.is_admin() or a.created_by = auth.uid() or (public.is_manager() and public.can_access_branch(a.branch_id))) then
    raise exception 'Not authorised' using errcode = '42501'; end if;
  update staff_assignments set revoked_at = now(), revoked_by = auth.uid() where id = p_id and revoked_at is null;
end $$;

-- ── 8. Cross-branch stock transfers (request → approve/dispatch → receive) ──────
create or replace function public.request_transfer(p_from uuid, p_to uuid, p_product uuid, p_qty int, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org(); v_id uuid;
begin
  if v_org is null then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_from = p_to then raise exception 'Choose two different branches'; end if;
  if not (public.can_access_branch(p_from) or public.can_access_branch(p_to)) then raise exception 'Not authorised for these branches' using errcode = '42501'; end if;
  if (select count(*) from branches where id in (p_from, p_to) and org_id = v_org and is_active) <> 2 then raise exception 'Branches must belong to your organisation'; end if;
  if not exists (select 1 from products where id = p_product and org_id = v_org) then raise exception 'Product not found'; end if;
  insert into branch_transfers (org_id, from_branch, to_branch, product_id, qty, note) values (v_org, p_from, p_to, p_product, p_qty, p_note) returning id into v_id;
  return v_id;
end $$;

create or replace function public.approve_transfer(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare t branch_transfers;
begin
  select * into t from branch_transfers where id = p_id and org_id = public.current_org() for update;
  if not found or t.status <> 'requested' then raise exception 'Transfer is not awaiting approval'; end if;
  if not (public.is_manager() and public.can_access_branch(t.from_branch)) then raise exception 'Only a manager of the sending branch can approve' using errcode = '42501'; end if;
  if t.requested_by = auth.uid() and not public.is_admin() then raise exception 'You cannot approve your own request' using errcode = '42501'; end if;
  insert into stock_movements (org_id, branch_id, product_id, delta, reason, note) values (t.org_id, t.from_branch, t.product_id, -t.qty, 'transfer_out', 'Transfer ' || t.id);
  update branch_transfers set status = 'in_transit', approved_by = auth.uid(), approved_at = now() where id = t.id;
end $$;

create or replace function public.receive_transfer(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare t branch_transfers;
begin
  select * into t from branch_transfers where id = p_id and org_id = public.current_org() for update;
  if not found or t.status <> 'in_transit' then raise exception 'Transfer is not in transit'; end if;
  if not public.can_access_branch(t.to_branch) then raise exception 'Only the receiving branch can confirm receipt' using errcode = '42501'; end if;
  insert into stock_movements (org_id, branch_id, product_id, delta, reason, note) values (t.org_id, t.to_branch, t.product_id, t.qty, 'transfer_in', 'Transfer ' || t.id);
  update branch_transfers set status = 'received', received_by = auth.uid(), received_at = now() where id = t.id;
end $$;

create or replace function public.close_transfer(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare t branch_transfers;
begin
  select * into t from branch_transfers where id = p_id and org_id = public.current_org() for update;
  if not found or t.status not in ('requested', 'in_transit') then raise exception 'Transfer can no longer be cancelled'; end if;
  if t.status = 'requested' then
    if not (t.requested_by = auth.uid() or (public.is_manager() and (public.can_access_branch(t.from_branch) or public.can_access_branch(t.to_branch)))) then raise exception 'Not authorised' using errcode = '42501'; end if;
    update branch_transfers set status = 'rejected' where id = t.id;
  else
    if not (public.is_manager() and public.can_access_branch(t.from_branch)) then raise exception 'Only a manager of the sending branch can cancel a shipment' using errcode = '42501'; end if;
    insert into stock_movements (org_id, branch_id, product_id, delta, reason, note) values (t.org_id, t.from_branch, t.product_id, t.qty, 'transfer_in', 'Transfer cancelled ' || t.id);
    update branch_transfers set status = 'cancelled' where id = t.id;
  end if;
end $$;

grant execute on function public.admin_update_staff, public.invite_staff, public.revoke_invitation, public.claim_invitation, public.create_organisation,
  public.assign_temp_branch, public.revoke_temp_assignment, public.request_transfer, public.approve_transfer, public.receive_transfer, public.close_transfer to authenticated;
revoke execute on function public.admin_update_staff, public.invite_staff, public.revoke_invitation, public.claim_invitation, public.create_organisation,
  public.assign_temp_branch, public.revoke_temp_assignment, public.request_transfer, public.approve_transfer, public.receive_transfer, public.close_transfer from anon, public;

-- ── 9. org_id defaults: the ERP no longer hardcodes an organisation id; RLS + defaults scope every write ──
do $$ declare t text; begin
  foreach t in array array['loyalty_rules', 'loyalty_ledger', 'coupons', 'eye_examinations', 'crm_settings', 'appointments'] loop
    if to_regclass('public.' || t) is not null then execute format('alter table %I alter column org_id set default public.current_org()', t); end if;
  end loop; end $$;

-- >>> 20261122010000_org_driven_permissions.sql
-- Database-driven organisation resolution, org defaults and role permissions (replaces hardcoded org id / city / state / role checks)

-- 1. Site -> organisation mapping (public website resolves its tenant from the request host)
create table if not exists site_domains (
  host text primary key, org_id uuid not null references organizations(id) on delete cascade, is_default boolean not null default false);
create unique index if not exists site_domains_one_default on site_domains (org_id) where is_default;
alter table site_domains enable row level security;
drop policy if exists sd_admin on site_domains;
create policy sd_admin on site_domains for all using (org_id = public.current_org() and public.is_admin()) with check (org_id = public.current_org() and public.is_admin());
-- single-tenant installs keep working: the only organisation becomes the default site
insert into site_domains (host, org_id, is_default)
select 'default', id, true from organizations where (select count(*) from organizations) = 1 on conflict do nothing;

create or replace function public.default_org() returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select org_id from site_domains where is_default limit 1),
                  (select id from organizations where (select count(*) from organizations) = 1)) $$;
create or replace function public.resolve_org(p_host text default null) returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select org_id from site_domains where host = regexp_replace(lower(coalesce(p_host,'')), '^www\.|:\d+$', '', 'g') limit 1),
                  public.default_org()) $$;
grant execute on function public.resolve_org(text), public.default_org() to anon, authenticated;

-- 2. Organisation defaults live in org_settings (default_city / default_state / default_pincode / home_state_code)
create or replace function public.org_default_text(p_key text, p_fallback text default '', p_org uuid default null) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select value #>> '{}' from org_settings where org_id = coalesce(p_org, public.current_org(), public.default_org()) and key = p_key), p_fallback) $$;
grant execute on function public.org_default_text(text,text,uuid) to anon, authenticated;
-- backfill from each organisation's own existing customers (no invented values)
insert into org_settings (org_id, key, value)
select org_id, k, to_jsonb(v) from (
  select org_id, 'default_city' k, mode() within group (order by city) v from customers where coalesce(city,'')<>'' group by org_id
  union all select org_id, 'default_state', mode() within group (order by state) from customers where coalesce(state,'')<>'' group by org_id
  union all select org_id, 'default_pincode', mode() within group (order by pincode) from customers where coalesce(pincode,'')<>'' group by org_id) s
where v is not null on conflict do nothing;
-- column defaults that hardcoded 'Tamil Nadu'
do $$ declare r record; begin
  for r in select table_name, column_name from information_schema.columns where table_schema='public' and column_default like '%Tamil Nadu%' loop
    execute format('alter table public.%I alter column %I set default public.org_default_text(''default_state'','''')', r.table_name, r.column_name);
  end loop;
  -- staff-written tables without an org default now fill org_id from the signed-in staff member
  for r in select c.table_name from information_schema.columns c join pg_class k on k.relname=c.table_name and k.relnamespace='public'::regnamespace and k.relkind='r'
           where c.table_schema='public' and c.column_name='org_id' and c.column_default is null loop
    execute format('alter table public.%I alter column org_id set default public.current_org()', r.table_name);
  end loop;
end $$;

-- website customer auto-creation: org from signup metadata (validated) or the default site; place defaults from org settings
create or replace function public.sync_auth_to_customer()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_br uuid; v_name text; v_phone text; v_inv staff_invitations%rowtype;
begin
  if (new.raw_user_meta_data->>'is_staff') = 'true' then
    select * into v_inv from staff_invitations where lower(email) = lower(new.email) and accepted_at is null and revoked_at is null and expires_at > now() limit 1;
    insert into profiles (id, full_name, org_id) values (new.id, coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''), split_part(new.email,'@',1)), v_inv.org_id) on conflict (id) do nothing;
    if v_inv.id is not null then update staff_invitations set accepted_user_id = new.id, accepted_at = now() where id = v_inv.id; end if;
    return new;
  end if;
  if exists (select 1 from customers where auth_user_id = new.id) then return new; end if;
  select id into v_org from organizations where id::text = new.raw_user_meta_data->>'org_id';
  v_org := coalesce(v_org, public.default_org());
  if v_org is null then return new; end if;   -- ambiguous tenant: the site links the customer after login via resolve_org()
  select id into v_br from branches where org_id = v_org and is_active order by name limit 1;
  v_name  := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''), split_part(new.email,'@',1), 'Customer');
  v_phone := coalesce(nullif(trim(new.raw_user_meta_data->>'phone'),''), '');
  insert into customers (org_id, branch_id, full_name, phone, email, auth_user_id, city, state, pincode, notes)
  values (v_org, v_br, v_name, v_phone, new.email, new.id,
    public.org_default_text('default_city','',v_org), public.org_default_text('default_state','',v_org), public.org_default_text('default_pincode','',v_org), 'Auto-created from website portal');
  return new;
end $$;

-- 3. Role permissions (data, per organisation). Owner/admin are always full-access; other roles come from this table.
create table if not exists permission_catalog (key text primary key, description text not null, default_roles text[] not null default '{}');
insert into permission_catalog (key, description, default_roles) values
 ('finance.view',    'View cashbook, day closing and GST periods',        '{branch_manager}'),
 ('finance.manage',  'Close days and manage GST periods',                 '{}'),
 ('expenses.manage', 'Create and edit expenses',                          '{branch_manager}'),
 ('purchases.manage','View and manage suppliers and purchase invoices',   '{branch_manager}'),
 ('credit_notes.issue','Issue credit notes / refunds',                    '{branch_manager}')
on conflict (key) do nothing;
create table if not exists role_permissions (
  org_id uuid not null references organizations(id) on delete cascade, role_key text not null check (role_key in ('branch_manager','staff')),
  permission text not null references permission_catalog(key), primary key (org_id, role_key, permission));
alter table permission_catalog enable row level security; alter table role_permissions enable row level security;
drop policy if exists pc_read on permission_catalog; create policy pc_read on permission_catalog for select using (public.current_org() is not null);
drop policy if exists rp_read on role_permissions; create policy rp_read on role_permissions for select using (org_id = public.current_org());
revoke insert, update, delete on permission_catalog, role_permissions from anon, authenticated;
create or replace function public.seed_org_permissions(p_org uuid) returns void language sql security definer set search_path = public as $$
  insert into role_permissions (org_id, role_key, permission)
  select p_org, r, c.key from permission_catalog c, unnest(c.default_roles) r where r in ('branch_manager','staff') on conflict do nothing $$;
create or replace function public.trg_org_seed_permissions() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.seed_org_permissions(new.id); return new; end $$;
drop trigger if exists trg_org_perm_seed on organizations;
create trigger trg_org_perm_seed after insert on organizations for each row execute function public.trg_org_seed_permissions();
select public.seed_org_permissions(id) from organizations;

create or replace function public.has_permission(p text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles pr where pr.id = auth.uid() and pr.is_approved and not pr.deactivated
    and (pr.role_key in ('owner','admin') or exists (select 1 from role_permissions rp where rp.org_id = pr.org_id and rp.role_key = pr.role_key and rp.permission = p))) $$;

create or replace function public.set_role_permission(p_role text, p_permission text, p_allowed boolean) returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org();
begin
  if public.current_role_key() <> 'owner' then raise exception 'Only an owner can change role permissions' using errcode='42501'; end if;
  if p_role not in ('branch_manager','staff') then raise exception 'Unknown role'; end if;
  if p_allowed then insert into role_permissions (org_id, role_key, permission) values (v_org, p_role, p_permission) on conflict do nothing;
  else delete from role_permissions where org_id = v_org and role_key = p_role and permission = p_permission; end if;
  insert into audit_log (org_id, table_name, action, new_data) values (v_org, 'role_permissions', case when p_allowed then 'GRANT' else 'REVOKE' end, jsonb_build_object('role', p_role, 'permission', p_permission));
end $$;

-- 4. Enforcement: writes via trigger (also stops SECURITY DEFINER paths), reads via restrictive RLS
create or replace function public.enforce_permission() returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and public.current_org() is not null and not public.has_permission(tg_argv[0]) then
    raise exception 'Access denied: requires permission %', tg_argv[0] using errcode='42501'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create or replace function public.apply_permission(t text, p_write text, p_read text) returns void language plpgsql as $$
begin
  if to_regclass('public.'||t) is null then return; end if;
  execute format('drop trigger if exists trg_01_perm on public.%I', t);
  execute format('create trigger trg_01_perm before insert or update or delete on public.%I for each row execute function public.enforce_permission(%L)', t, p_write);
  if p_read is not null then
    execute format('drop policy if exists perm_read on public.%I', t);
    execute format('create policy perm_read on public.%I as restrictive for select using (public.current_org() is null or public.has_permission(%L))', t, p_read);
  end if;
end $$;
select public.apply_permission('expenses','expenses.manage','expenses.manage');
select public.apply_permission('day_closings','finance.manage','finance.view');
select public.apply_permission('gst_periods','finance.manage','finance.view');
select public.apply_permission('suppliers','purchases.manage','purchases.manage');
select public.apply_permission('purchase_invoices','purchases.manage','purchases.manage');
select public.apply_permission('purchase_items','purchases.manage','purchases.manage');
select public.apply_permission('credit_notes','credit_notes.issue',null);
select public.apply_permission('credit_note_lines','credit_notes.issue',null);
-- cashbook is written by the payment trigger on every sale (must stay writable); only reading is restricted
do $$ begin if to_regclass('public.cashbook') is not null then
  drop policy if exists perm_read on cashbook;
  create policy perm_read on cashbook as restrictive for select using (public.current_org() is null or public.has_permission('finance.view')); end if; end $$;

-- 5. Tenant-aware public (anon) reads. The website sends its host in the x-site-host header (PostgREST exposes it);
--    signed-in staff always resolve to their own organisation.
create or replace function public.request_org() returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(public.current_org(),
    public.resolve_org(nullif(current_setting('request.headers', true), '')::json ->> 'x-site-host')) $$;
grant execute on function public.request_org() to anon, authenticated;

do $$ declare r record; begin
  for r in select p.schemaname, p.tablename, p.policyname, p.roles, p.qual from pg_policies p
    where p.schemaname = 'public' and p.cmd = 'SELECT' and ('anon' = any(p.roles) or 'public' = any(p.roles))
      and p.policyname not like '%\_tenant' and exists (select 1 from information_schema.columns c where c.table_schema='public' and c.table_name=p.tablename and c.column_name='org_id')
      and coalesce(p.qual,'') not like '%request_org%' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    execute format('create policy %I on public.%I for select to %s using ((%s) and org_id = public.request_org())',
      r.policyname, r.tablename, array_to_string(r.roles, ','), coalesce(r.qual,'true'));
  end loop;
end $$;

create or replace view public.public_site_settings as
  select key, value from public.org_settings
  where org_id = public.request_org() and key in ('whatsapp_number', 'instagram', 'analytics_id');
grant select on public.public_site_settings to anon, authenticated;

create or replace view public_catalog as
select p.id, p.org_id, p.kind, p.sku, b.name as brand, p.model, p.collection, p.gender, p.selling_price, p.mrp,
  p.power_eligible, p.featured, p.new_arrival, p.bestseller, p.short_desc, p.description, p.images, p.attrs,
  coalesce((select sum(s.qty) from stock s where s.product_id = p.id), 0) > 0 as in_stock,
  coalesce((select sum(s.qty) from stock s where s.product_id = p.id), 0)::int as stock_qty,
  coalesce(v.today_views, 0)::int as today_views
from products p
  left join brands b on b.id = p.brand_id
  left join product_view_counts v on v.product_id = p.id
where p.visible_on_website and p.status = 'active' and p.org_id = public.request_org();
grant select on public_catalog to anon, authenticated;

-- >>> 20261123000000_tenant_perms_ratelimit.sql
-- Domain→organisation mapping, configurable role permissions, export audit, rate limiting, branch-aware storage.

-- ── 1. Domains (storefront resolves the tenant from the request host) ───────────
create table if not exists org_domains (
  domain text primary key check (domain = lower(domain) and domain ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$'),
  org_id uuid not null references organizations(id) on delete cascade,
  created_at timestamptz not null default now(), created_by uuid default auth.uid());
alter table org_domains enable row level security;
drop policy if exists domains_sel on org_domains;
create policy domains_sel on org_domains for select to authenticated using (org_id = public.current_org() and public.is_admin());
revoke insert, update, delete on org_domains from anon, authenticated;
drop trigger if exists trg_domains_audit on org_domains;
alter table org_domains add column if not exists id uuid not null default gen_random_uuid();
create trigger trg_domains_audit after insert or delete on org_domains for each row execute function audit_row();
create or replace function public.org_for_host(p_host text) returns uuid language sql stable security definer set search_path = public as
$$ select org_id from org_domains where domain = lower(regexp_replace(coalesce(p_host, ''), ':\d+$', '')) limit 1 $$;
revoke execute on function public.org_for_host from anon, authenticated, public;
create or replace function public.add_org_domain(p_domain text) returns void language plpgsql security definer set search_path = public as $$
declare d text := lower(trim(p_domain));
begin
  if not public.is_admin() then raise exception 'Only owners and admins can manage domains' using errcode = '42501'; end if;
  if d !~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$' then raise exception 'Enter a valid domain, e.g. shop.example.com'; end if;
  begin insert into org_domains (domain, org_id) values (d, public.current_org());
  exception when unique_violation then raise exception 'That domain is already registered'; end;
end $$;
create or replace function public.remove_org_domain(p_domain text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only owners and admins can manage domains' using errcode = '42501'; end if;
  delete from org_domains where domain = lower(trim(p_domain)) and org_id = public.current_org();
end $$;

-- Customer signups land in the organisation named by the storefront (validated), else the first organisation.
create or replace function public.sync_auth_to_customer() returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_br uuid; v_name text; v_phone text; v_meta text := new.raw_user_meta_data->>'org_id';
begin
  if (new.raw_user_meta_data->>'is_staff') = 'true' then
    insert into public.profiles (id, full_name) values (new.id, coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1))) on conflict (id) do nothing;
    return new;
  end if;
  if exists (select 1 from public.customers where auth_user_id = new.id) then return new; end if;
  if v_meta ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then select id into v_org from public.organizations where id = v_meta::uuid; end if;
  if v_org is null then select id into v_org from public.organizations order by created_at limit 1; end if;
  if v_org is null then return new; end if;
  select id into v_br from public.branches where org_id = v_org and is_active order by name limit 1;
  v_name := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1), 'Customer');
  v_phone := coalesce(nullif(trim(new.raw_user_meta_data->>'phone'), ''), '');
  insert into public.customers (org_id, branch_id, full_name, phone, email, auth_user_id, notes) values (v_org, v_br, v_name, v_phone, new.email, new.id, 'Auto-created from website portal');
  return new;
end $$;

-- ── 2. Configurable role permissions (replaces hard "managers only") ────────────
create table if not exists role_permissions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id) on delete cascade,
  role_key text not null check (role_key in ('branch_manager', 'staff')),
  permission text not null check (permission in ('finance_view', 'expenses', 'day_closing', 'catalogue_edit')),
  allowed boolean not null, updated_by uuid default auth.uid(), updated_at timestamptz not null default now(),
  unique (org_id, role_key, permission));
-- 20261122010000 already created role_permissions as a bare grant table
-- (org_id, role_key, permission) with no `allowed` flag, so the CREATE TABLE
-- above is skipped there. Add the columns has_perm() reads either way; a default
-- is required because that table is already seeded. 20261128000000 repeats this
-- normalisation for databases where this migration ran against the older shape.
alter table role_permissions add column if not exists allowed boolean not null default true;
alter table role_permissions add column if not exists updated_by uuid default auth.uid();
alter table role_permissions add column if not exists updated_at timestamptz not null default now();
-- audit_row() reads coalesce(new.id, old.id), but the 20261122010000 shape has
-- no surrogate key (its PK is org_id+role_key+permission). Same treatment as
-- org_domains gets above; a table that already has `id` is left alone.
alter table role_permissions add column if not exists id uuid not null default gen_random_uuid();
alter table role_permissions enable row level security;
drop policy if exists roleperm_sel on role_permissions;
create policy roleperm_sel on role_permissions for select to authenticated using (org_id = public.current_org());
revoke insert, update, delete on role_permissions from anon, authenticated;
drop trigger if exists trg_roleperm_audit on role_permissions;
create trigger trg_roleperm_audit after insert or update or delete on role_permissions for each row execute function audit_row();
-- Defaults (no row): branch managers allowed, staff denied. Owners/admins always allowed.
create or replace function public.has_perm(p text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(case when r in ('owner', 'admin') then true
    else coalesce((select allowed from role_permissions rp where rp.org_id = public.current_org() and rp.role_key = r and rp.permission = p), r = 'branch_manager') end, false)
  from (select public.current_role_key() r) x $$;
create or replace function public.my_permissions() returns text[] language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(p), '{}') from unnest(array['finance_view', 'expenses', 'day_closing', 'catalogue_edit']) p where public.has_perm(p) $$;
-- This migration has existed with both p_perm and p_permission in deployments.
-- Drop the exact signature before recreating it so either version upgrades cleanly.
drop function if exists public.set_role_permission(text, text, boolean);
create function public.set_role_permission(p_role text, p_permission text, p_allowed boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only owners and admins can change permissions' using errcode = '42501'; end if;
  insert into role_permissions (org_id, role_key, permission, allowed) values (public.current_org(), p_role, p_permission, p_allowed)
  on conflict (org_id, role_key, permission) do update set allowed = excluded.allowed, updated_by = auth.uid(), updated_at = now();
end $$;

do $$
declare
  BR text := 'org_id = public.current_org() and public.can_access_branch(branch_id)';
  r record; p record;
begin
  create temp table _pp (tbl text, rd text, wr text) on commit drop;
  insert into _pp values
    ('cashbook', BR || ' and public.has_perm(''finance_view'')', null),
    ('purchase_invoices', BR || ' and public.has_perm(''finance_view'')', BR || ' and public.has_perm(''finance_view'')'),
    ('gst_periods', 'org_id = public.current_org() and public.has_perm(''finance_view'')', 'org_id = public.current_org() and public.has_perm(''finance_view'')'),
    ('expenses', BR || ' and public.has_perm(''expenses'')', BR || ' and public.has_perm(''expenses'')'),
    ('day_closings', BR || ' and public.has_perm(''day_closing'')', BR || ' and public.has_perm(''day_closing'')'),
    ('suppliers', 'org_id = public.current_org()', 'org_id = public.current_org() and public.has_perm(''catalogue_edit'')'),
    ('products', 'org_id = public.current_org()', 'org_id = public.current_org() and public.has_perm(''catalogue_edit'')'),
    ('brands', 'org_id = public.current_org()', 'org_id = public.current_org() and public.has_perm(''catalogue_edit'')'),
    ('lens_packages', 'org_id = public.current_org()', 'org_id = public.current_org() and public.has_perm(''catalogue_edit'')'),
    ('lens_options', 'org_id = public.current_org()', 'org_id = public.current_org() and public.has_perm(''catalogue_edit'')');
  for r in select * from _pp loop
    continue when to_regclass('public.' || r.tbl) is null;
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = r.tbl and policyname like '%\_rls\_%' loop
      execute format('drop policy %I on %I', p.policyname, r.tbl); end loop;
    execute format('create policy %I on %I for select to authenticated using (%s)', r.tbl || '_rls_sel', r.tbl, r.rd);
    if r.wr is not null then
      execute format('create policy %I on %I for insert to authenticated with check (%s)', r.tbl || '_rls_ins', r.tbl, r.wr);
      execute format('create policy %I on %I for update to authenticated using (%s) with check (%s)', r.tbl || '_rls_upd', r.tbl, r.wr, r.wr);
    end if;
  end loop;
end $$;

-- ── 3. Export audit ─────────────────────────────────────────────────────────────
create or replace function public.log_export(p_kind text, p_rows int, p_detail jsonb default '{}') returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.current_org() is null then raise exception 'Not authorised' using errcode = '42501'; end if;
  insert into audit_log (org_id, user_id, table_name, action, new_data)
  values (public.current_org(), auth.uid(), left(coalesce(p_kind, 'export'), 60), 'EXPORT', jsonb_build_object('rows', p_rows, 'detail', p_detail, 'role', public.current_role_key()));
end $$;
grant execute on function public.log_export to authenticated;
revoke execute on function public.log_export from anon, public;

-- ── 4. Rate limiting (DB-backed, works on serverless; service role only) ────────
create table if not exists rate_limits (key text not null, window_start timestamptz not null, hits int not null default 1, primary key (key, window_start));
alter table rate_limits enable row level security;
revoke all on rate_limits from anon, authenticated;
create or replace function public.rate_limit_hit(p_key text, p_limit int, p_window_secs int) returns boolean
language plpgsql security definer set search_path = public as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_secs) * p_window_secs); h int;
begin
  insert into rate_limits (key, window_start) values (left(p_key, 200), w)
  on conflict (key, window_start) do update set hits = rate_limits.hits + 1 returning hits into h;
  if random() < 0.02 then delete from rate_limits where window_start < now() - interval '1 day'; end if;
  return h <= p_limit;
end $$;
revoke execute on function public.rate_limit_hit from anon, authenticated, public;
grant execute on function public.rate_limit_hit to service_role;
grant execute on function public.org_for_host to service_role;

-- ── 5. Storage: staff read repair photos only for customers whose repairs they can access ──
drop policy if exists repair_files_staff_read on storage.objects;
create policy repair_files_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'repair-images' and (storage.foldername(name))[1] = public.current_org()::text
    and (public.is_admin() or exists (select 1 from repairs r where r.customer_id::text = (storage.foldername(name))[2])));

-- >>> 20261124000000_customer_portal_lockdown.sql
-- Customer portal lockdown.
-- 1) One login <-> one customer row (a customer row can never be shared by two logins).
create unique index if not exists customers_auth_user_uq on customers (auth_user_id) where auth_user_id is not null;

-- 2) cust_self_update lets a website customer UPDATE their own row, which until now included identity/ownership
--    columns (auth_user_id, org_id, codes, status, tags, notes, referral links). Freeze those for non-staff.
create or replace function public.customers_protect_cols() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or current_setting('role', true) = 'service_role' then return new; end if;   -- server/service paths
  if public.current_org() is not null then return new; end if;                                       -- approved staff
  if new.auth_user_id is distinct from old.auth_user_id or new.org_id is distinct from old.org_id
     or new.customer_code is distinct from old.customer_code or new.vision_id is distinct from old.vision_id
     or new.status is distinct from old.status or new.tags is distinct from old.tags
     or new.notes is distinct from old.notes or new.branch_id is distinct from old.branch_id
     or new.referral_code is distinct from old.referral_code or new.referred_by_customer is distinct from old.referred_by_customer
     or new.gstin is distinct from old.gstin or new.created_at is distinct from old.created_at then
    raise exception 'These customer fields can only be changed by the store';
  end if;
  return new;
end $$;
drop trigger if exists trg_customers_protect_cols on customers;
create trigger trg_customers_protect_cols before update on customers for each row execute function public.customers_protect_cols();

-- >>> 20261125010000_fix_patient_customer_id.sql
-- ─── Fix: POS cannot place an order — sales.patient_customer_id ────────────────────
--
-- Symptom at the counter: pressing Pay in the POS returns
--   "That field could not be saved — the app may be out of date.
--    Reload the page and try again."
-- for every order, so no sale can be created.
--
-- Cause: sales.patient_customer_id and lab_orders.patient_customer_id exist in the
-- database as NOT NULL with no default, but nothing ever writes them — place_sale()
-- (the one RPC every POS and website order goes through) does not list them in its
-- INSERT. Postgres therefore rejects the very first statement of place_sale with
--
--   null value in column "patient_customer_id" of relation "sales"
--   violates not-null constraint
--
-- and errors.ts maps `column "..." of relation` to the message above, which is why
-- a not-null violation is reported as a stale-schema problem.
--
-- The patient is the person the lenses are for. At the counter that is the customer
-- the sale is being rung up for, which is exactly the value the pre-existing sales
-- rows already hold (patient_customer_id = customer_id on ORD-0001..0004). So the
-- column is back-filled rather than relaxed: the NOT NULL invariant stays true for
-- every writer — place_sale today, and any direct insert tomorrow — without having
-- to keep editing the place_sale body (it is rewritten by several migrations).

create or replace function public.fill_patient_customer_id() returns trigger
language plpgsql as $$
begin
  new.patient_customer_id := coalesce(new.patient_customer_id, new.customer_id);
  return new;
end $$;

-- Postgres has no CREATE TRIGGER IF NOT EXISTS, hence the DO block.
do $$
begin
  drop trigger if exists trg_sales_patient on sales;
  create trigger trg_sales_patient
    before insert on sales
    for each row execute function public.fill_patient_customer_id();

  drop trigger if exists trg_lab_orders_patient on lab_orders;
  create trigger trg_lab_orders_patient
    before insert on lab_orders
    for each row execute function public.fill_patient_customer_id();
end $$;

-- >>> 20261125020000_site_pages.sql
-- Database-driven website pages, size/buying guides and eye-consultation config (edited in ERP > Website > Pages & Guides).
create table if not exists site_pages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  slug text not null, kind text not null default 'page' check (kind in ('page','guide','config')),
  title text not null, subtitle text, hero_image text,
  body jsonb not null default '{}'::jsonb,   -- {sections:[{heading,body,icon}], table:{headers:[],rows:[[]]}, stats:[{value,label}], ...config keys}
  is_active boolean not null default true, show_in_nav boolean not null default false, display_order int not null default 0,
  updated_at timestamptz not null default now(), unique (org_id, slug));
alter table site_pages enable row level security;
create policy sp_anon on site_pages for select to anon, authenticated using (is_active);
create policy sp_staff on site_pages for select to authenticated using (org_id = public.current_org());
create policy sp_ins on site_pages for insert to authenticated with check (org_id = public.current_org() and public.is_admin());
create policy sp_upd on site_pages for update to authenticated using (org_id = public.current_org() and public.is_admin()) with check (org_id = public.current_org());
create policy sp_del on site_pages for delete to authenticated using (org_id = public.current_org() and public.is_admin());
create or replace function public.sp_touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger trg_sp_touch before update on site_pages for each row execute function public.sp_touch();

-- Starter content (editable). Inserted once per organisation.
insert into site_pages (org_id, slug, kind, title, subtitle, body, show_in_nav, display_order)
select o.id, v.slug, v.kind, v.title, v.subtitle, v.body::jsonb, v.nav, v.ord from organizations o, (values
 ('guide-eyeglasses','guide','Frame Size Guide','Find the frame that fits your face','{"sections":[{"heading":"Read your frame size","body":"Three numbers are printed inside the temple arm, e.g. 52-18-140: lens width, bridge width and temple length (mm)."},{"heading":"Measure your face","body":"Hold a ruler across your cheekbones. Under 125mm is narrow, 125–135mm medium, above 135mm wide."}],"table":{"headers":["Fit","Lens width","Bridge","Temple"],"rows":[["Narrow","44–48","16–18","130–135"],["Medium","49–53","17–19","135–140"],["Wide","54–58","18–20","140–150"]]}}',false,10),
 ('guide-sunglasses','guide','Sunglasses Guide','Protection and style, explained','{"sections":[{"heading":"UV400 protection","body":"Look for UV400 so both UVA and UVB rays are blocked."},{"heading":"Polarised lenses","body":"Cut glare from roads and water, ideal for driving and travel."},{"heading":"Lens colour","body":"Grey keeps true colour, brown boosts contrast, green is balanced for everyday wear."}]}',false,11),
 ('guide-contact-lenses','guide','Contact Lens Guide','Choose the right lenses','{"sections":[{"heading":"Daily vs monthly","body":"Dailies are thrown away each night for maximum hygiene. Monthlies are economical with a care routine."},{"heading":"Astigmatism","body":"Toric lenses correct astigmatism and need a fitting."},{"heading":"Prescription needed","body":"Contact lens power differs from spectacle power. Book a fitting if you are new to lenses."}]}',false,12),
 ('guide-computer-glasses','guide','Computer Glasses Guide','Comfort for long screen hours','{"sections":[{"heading":"Blue-light filter","body":"Reduces high-energy blue light from screens, helping with eye strain and sleep."},{"heading":"20-20-20 rule","body":"Every 20 minutes look at something 20 feet away for 20 seconds."},{"heading":"Anti-reflective coating","body":"Cuts screen glare so text looks crisper."}]}',false,13),
 ('guide-lenses','guide','Lens & Coating Guide','Index, designs and coatings','{"sections":[{"heading":"Lens index","body":"Higher index means thinner, lighter lenses. Choose 1.67 or 1.74 for strong powers."},{"heading":"Designs","body":"Single vision for one distance, bifocal or progressive for near and far."},{"heading":"Coatings","body":"Anti-glare, scratch-resistant, hydrophobic and blue-cut coatings extend life and comfort."}]}',false,14),
 ('about','page','About Us','Caring for your eyes since 1998','{"stats":[{"value":"25+","label":"Years of trust"},{"value":"2","label":"Stores"},{"value":"100%","label":"Genuine brands"}],"sections":[{"heading":"Our story","body":"Power Eyes Opticals began in Mogappair, Chennai, with one promise: honest, expert eye care for every family."},{"heading":"What we stand for","body":"Authentic brands, transparent pricing, free lifetime adjustments and complete prescription privacy."}]}',true,1),
 ('clinic','page','Our Eye Clinic','Clinic-grade eye testing in-store','{"sections":[{"heading":"Comprehensive eye test","body":"Auto-refraction, subjective refinement, binocular vision checks and eye-health screening by qualified optometrists."},{"heading":"Contact lens fitting","body":"Trial lenses, handling training and follow-ups."},{"heading":"Children''s eye care","body":"Gentle, child-friendly testing and myopia guidance."}]}',true,2),
 ('lab','page','Our Lab','Precision lenses, made in-house','{"sections":[{"heading":"Precision edging","body":"Digital centration and computer-controlled edging for accurate fitting."},{"heading":"Quality checks","body":"Every pair passes power, axis, coating and cosmetic inspection before delivery."},{"heading":"Fast turnaround","body":"Most single-vision orders are ready within 24–48 hours."}]}',true,3),
 ('eye-consultation','config','Eye Consultation','Book a professional eye test','{"price":"","duration":"30 min","intro":"Professional eye care at our stores.","types":["Comprehensive Eye Test","Contact Lens Fitting","Follow Up","Consultation"],"times":["09:30 AM","10:00 AM","10:30 AM","11:00 AM","02:00 PM","02:30 PM","03:00 PM","04:00 PM","04:30 PM"],"cta":"Confirm via WhatsApp","note":"We confirm within 30 minutes.","closed_weekdays":[]}',false,4)
) as v(slug,kind,title,subtitle,body,nav,ord)
on conflict (org_id, slug) do nothing;

-- Listing-page hero text (title/subtitle/hero_image) editable per category.
insert into site_pages (org_id, slug, kind, title, subtitle, body, display_order)
select o.id, v.slug, 'config', v.title, v.subtitle, '{}'::jsonb, v.ord from organizations o, (values
 ('hero-eyeglasses','Eyeglasses','Prescription frames for every face and lifestyle',20),
 ('hero-sunglasses','Sunglasses','Style meets protection – regular & prescription sunglasses',21),
 ('hero-contact-lenses','Contact Lenses','Daily, monthly and coloured lenses from leading brands',22),
 ('hero-computer-glasses','Computer & Blue Light Glasses','Protect your eyes from digital strain',23),
 ('hero-lenses','Lens & Coatings','Choose the right index, design and coating',24)
) as v(slug,title,subtitle,ord) on conflict (org_id, slug) do nothing;

-- Policy / FAQ pages (seeded from the previous hard-coded content; edit in Website Studio).
insert into site_pages (org_id, slug, kind, title, subtitle, body, show_in_nav, display_order)
select o.id, v.slug, 'page', v.title, v.subtitle, v.body::jsonb, false, v.ord from organizations o, (values
  ('privacy', 'Privacy Policy', 'How we collect, use and protect your data', $j${"sections":[{"heading":"Information We Collect","body":"When you use the Power Eyes Opticals website or visit our stores, we collect information you provide directly: your name, phone number and email address when you create an account or place an order; your eye prescription (SPH, CYL, Axis, ADD, PD) when you upload a prescription or book a lens order; your delivery address when you choose home delivery; your payment method details, which are processed securely by Razorpay and never stored on our servers; and any messages you send us via our contact form or WhatsApp.\n\nWe also collect information automatically: pages visited, time spent on each page, browser type and device type through standard web analytics."},{"heading":"How We Use Your Information","body":"We use your information to process and fulfil your orders, send order confirmations and status updates via WhatsApp and email, prepare your prescription lenses accurately and safely, communicate with you about appointments you book, send you information about offers and promotions if you have opted in, improve our website and services, and comply with legal obligations.\n\nYour prescription information is used only for fulfilling your lens order. It is shared with our lens laboratory partners only to the extent necessary to manufacture your lenses."},{"heading":"Eye Prescription Data","body":"Your eye prescription is sensitive health information. We treat it with the highest level of care. Your prescription is stored securely in our database and is accessible only to you through your Vision ID and to our trained optometrists and dispensing staff.\n\nWe do not sell, rent or share your prescription data with any third party for marketing purposes. Our lab partners receive only the prescription values necessary to manufacture your lenses and are contractually required to delete that data after production."},{"heading":"Sharing Your Information","body":"We share your information only in these limited circumstances: with Razorpay to process your payment; with our lens laboratory to manufacture your prescription lenses; with courier partners to deliver your order; with legal or regulatory authorities if required by law.\n\nWe do not sell your personal information to any third party."},{"heading":"Data Security","body":"We use industry-standard security measures including HTTPS encryption for all data transmission, secure database hosting via Supabase on AWS infrastructure, password hashing and secure session management, and regular security reviews.\n\nPayment card details are never stored on our servers — all payments are handled directly by Razorpay, which is PCI-DSS Level 1 certified."},{"heading":"Cookies","body":"Our website uses cookies for essential functions (keeping you logged in, remembering your cart) and analytics (understanding how visitors use our site via anonymous statistics). You can disable non-essential cookies in your browser settings without affecting core site functionality."},{"heading":"Your Rights","body":"You have the right to access the personal information we hold about you, correct any inaccurate information, request deletion of your account and associated data, opt out of marketing communications at any time, and download your prescription data.\n\nTo exercise any of these rights, email us at powereyes.chennai@gmail.com or contact us via WhatsApp on 9840496404."},{"heading":"Changes to This Policy","body":"We may update this privacy policy from time to time. We will notify registered customers of significant changes via email or WhatsApp. Continued use of our website after a change constitutes acceptance of the updated policy."}]}$j$, 30),
  ('terms', 'Terms of Service', 'The terms that apply when you use our website and stores', $j${"sections":[{"heading":"Acceptance of Terms","body":"By using the Power Eyes Opticals website (powereyes.in) or purchasing from our stores, you agree to these Terms of Service. If you do not agree, please do not use our website."},{"heading":"Products and Pricing","body":"All product prices are displayed in Indian Rupees (₹) and are inclusive of GST unless stated otherwise. Prices are subject to change without notice. In the event of a pricing error, we reserve the right to cancel the order and refund the amount paid. Product images are for illustration — actual colour and dimensions may vary slightly."},{"heading":"Prescription Accuracy","body":"You are responsible for providing an accurate, current prescription. Power Eyes Opticals will manufacture lenses based on the prescription you provide. We are not liable for vision problems resulting from an inaccurate prescription supplied by the customer. Prescriptions must be issued by a registered optometrist or ophthalmologist and must be valid (within 2 years for glasses, 1 year for contact lenses)."},{"heading":"Orders and Payment","body":"Placing an order constitutes an offer to purchase. We reserve the right to accept or decline any order. Full payment is required at the time of online order placement. For high-value or custom orders, we may require an advance payment confirmation before beginning production."},{"heading":"Delivery","body":"Delivery timelines are estimates, not guarantees. Power Eyes Opticals is not responsible for delays caused by courier partners, natural events or circumstances beyond our control. Risk of damage or loss passes to the customer upon delivery confirmation."},{"heading":"Returns and Exchanges","body":"Unworn frames may be returned within 7 days of purchase with original bill and packaging. Prescription lenses are custom-made and cannot be returned unless there is a manufacturing defect. If the lenses do not match the prescription you provided, we will remake them within 30 days at no charge. Hygiene products (contact lenses, nose pads) are non-returnable once opened."},{"heading":"Intellectual Property","body":"All content on this website including text, images, logos, and design is the property of Power Eyes Opticals. You may not reproduce, copy or distribute any content without prior written permission."},{"heading":"Limitation of Liability","body":"Power Eyes Opticals is not liable for any indirect, incidental or consequential damages arising from the use of our products or website. Our liability is limited to the value of the order in question. This does not affect your statutory rights under the Consumer Protection Act 2019."},{"heading":"Governing Law","body":"These terms are governed by the laws of India. Any disputes arising from these terms or your use of our website shall be subject to the exclusive jurisdiction of courts in Chennai, Tamil Nadu."}]}$j$, 31),
  ('returns', 'Returns & Exchange', 'Simple, hassle-free returns', $j${"sections":[{"icon":"✅","heading":"Frames — 7 Day Return","items":["Unworn and undamaged frames only","Original bill and packaging required","Return to any Power Eyes store in person","Full refund to original payment method within 5–7 business days","Exchange for a different frame of equal or higher value (pay difference)"]},{"icon":"🔭","heading":"Prescription Lenses — Not Returnable","items":["Prescription lenses are custom-made for your eyes and cannot be returned","If lenses do not match the prescription you provided, we will remake them free within 30 days","If there is a manufacturing defect (coating peeling, incorrect power), we replace at no charge","Power correction: if you return for a power change within 30 days and your Rx was issued by us, lenses are remade free"]},{"icon":"🔵","heading":"Contact Lenses — No Return Once Opened","items":["Sealed, unopened boxes may be exchanged within 7 days","Once the box is opened, contact lenses cannot be returned for hygiene reasons","Defective lenses (torn, damaged inside sealed pack) will be replaced"]},{"icon":"📦","heading":"Online Orders — Return Process","items":["Log in to My Account → My Orders → select order → Request Return (coming soon)","Or WhatsApp us on 9840496404 with your order number","We will arrange courier pickup from your address for orders above ₹2,000","For smaller orders, you can return to either store directly","Refund processed within 5–7 business days after we receive and inspect the item"]}]}$j$, 32),
  ('faq', 'Frequently Asked Questions', 'Quick answers about eye tests, frames, lenses and orders', $j${"faq":[{"title":"Eye Testing","items":[{"q":"Is the eye test free?","a":"Yes. A comprehensive eye test at both our Mogappair stores is completely free, with no obligation to purchase. We use digital auto-refractors for accurate results."},{"q":"How long does an eye test take?","a":"A standard comprehensive eye test takes 20–30 minutes. Contact lens fittings and children's tests may take slightly longer."},{"q":"How often should I get my eyes tested?","a":"Adults with no known issues: every 2 years. Children: annually. If you wear glasses or contact lenses, or have a family history of eye disease, annually is recommended."},{"q":"Can I bring my existing prescription from another clinic?","a":"Yes. We accept valid prescriptions from any registered ophthalmologist or optometrist. The prescription must be less than 2 years old for glasses and 1 year old for contact lenses."},{"q":"Do you test children's eyes?","a":"Yes. We offer specialist children's eye tests (below 16 years) free of charge. We recommend first eye test at age 3–4, then annually through school years."}]},{"title":"Ordering & Delivery","items":[{"q":"How long does it take to get my glasses ready?","a":"Single vision glasses: 2–3 working days. Progressive / bifocal lenses: 5–7 working days. High-power prescriptions may take longer. You'll receive a WhatsApp message when ready."},{"q":"Do you offer home delivery?","a":"Yes. We deliver across Chennai and major Indian cities. Free shipping on orders above ₹999. Express delivery (1–2 days) is available for ₹99."},{"q":"Can I pick up from the store?","a":"Yes. Store pickup is always free. Choose 'Store Pickup' at checkout and select your preferred store (Mogappair East or Mogappair West). We'll WhatsApp you when your order is ready."},{"q":"Can I order glasses online with my prescription?","a":"Yes. Upload a photo of your prescription during checkout, or enter values manually. Our optometrist reviews every prescription before the order goes to the lab."}]},{"title":"Products & Lenses","items":[{"q":"Are all products genuine?","a":"Yes. 100% of products sold at Power Eyes Opticals are purchased from authorised distributors. We do not sell grey market, parallel import or counterfeit products."},{"q":"What lens index should I choose?","a":"Our lens recommendation engine selects the right index based on your prescription. As a guide: mild powers (up to ±2D) use 1.56 standard; moderate (±2–4D) use 1.60; high (±4–6D) use 1.67; very high (above ±6D) use 1.74."},{"q":"Do you offer progressive lenses?","a":"Yes. We offer single vision, progressive, bifocal and occupational lenses. Progressive lenses are available from ₹3,990 with anti-reflective coating included."},{"q":"Can I add blue light filtering to any lens?","a":"Yes. Blue light filter is available as an add-on for all lens packages. We recommend it for customers who spend 4+ hours daily on screens."},{"q":"Do you sell contact lenses?","a":"Yes. We stock daily, monthly, toric and coloured contact lenses from brands including Alcon, Johnson & Johnson and Bausch & Lomb. A contact lens fitting is required for first-time wearers."}]},{"title":"Returns & Warranty","items":[{"q":"What is your return policy?","a":"You can return or exchange unworn frames within 7 days of purchase with the original bill. Prescription lenses cannot be returned unless there is a manufacturing defect. If your prescription was wrong, we will remake the lenses free of charge within 30 days."},{"q":"What does the warranty cover?","a":"All frames come with a 1-year manufacturing warranty covering defects in material and workmanship — hinge failures, coating peeling and nose pad defects. It does not cover accidental damage, scratches from normal use or lost frames."},{"q":"What if my lenses are scratched?","a":"We offer free adjustments for life on all frames purchased from us. Scratched lenses can be replaced at a discount — bring your original frame and prescription to any store."}]},{"title":"Payments","items":[{"q":"What payment methods do you accept?","a":"Online: UPI (Google Pay, PhonePe, Paytm), Credit/Debit Card, Net Banking via Razorpay. In-store: Cash, UPI, card. We also accept partial advance payment for prescription lens orders."},{"q":"Is online payment secure?","a":"Yes. All online payments are processed through Razorpay, which is PCI-DSS Level 1 compliant. We never store your card details."}]}]}$j$, 33)
) as v(slug,title,subtitle,body,ord) on conflict (org_id, slug) do nothing;
update site_pages set body = body || $j${"callout":{"title":"7-Day Easy Returns on Frames","text":"Return unworn frames within 7 days for a full refund — no questions asked."},"extra":{"icon":"✗","heading":"What's NOT Covered","items":["Accidental damage, scratches, breakage after delivery","Frames with signs of wear or alteration","Items returned after 7 days (unless manufacturing defect)","Customised or engraved products","Prescription lenses (custom-made for your eyes)","Opened contact lens boxes"]}}$j$::jsonb where slug = 'returns';

insert into site_pages (org_id, slug, kind, title, subtitle, body, display_order)
select o.id, v.slug, 'page', v.title, v.subtitle, v.body::jsonb, v.ord from organizations o, (values
  ('contact','Contact Us','We would love to hear from you',$j${"hours":"Mon - Sun: 10:00 AM - 9:00 PM","faqs":[{"q":"How can I book an eye test?","a":"You can book online at powereyes.in/eye-test, call us on 9840496404, or walk into any of our Mogappair stores. Appointments are free."},{"q":"What payment methods do you accept?","a":"We accept UPI (Google Pay, PhonePe, Paytm), Credit/Debit Cards, Net Banking, and Cash on Delivery for select locations."},{"q":"Do you accept prescriptions from other eye doctors?","a":"Yes, we accept valid prescriptions from any registered ophthalmologist or optometrist. Please bring the original prescription."},{"q":"What is your return and exchange policy?","a":"We offer easy returns within 7 days of purchase. Prescription glasses are eligible for lens power corrections within 30 days."},{"q":"How long does it take to get my glasses ready?","a":"Most single-vision glasses are ready in 2-3 days. Progressive or high-power lenses may take 5-7 working days."},{"q":"Do you offer home delivery?","a":"Yes, we deliver across Chennai and major Indian cities. Free shipping on orders above ₹999. Express delivery is available for ₹99."}]}$j$,34),
  ('kids','Kids Eyewear','Safe, durable and stylish glasses for children',$j${"ages":[{"range":"3–6 years","label":"Pre-School","desc":"Flexible hinges, soft nose pads, unbreakable TR90 frames"},{"range":"6–10 years","label":"Primary","desc":"Spring hinges, wide bridge, comes with warranty"},{"range":"10–14 years","label":"Middle School","desc":"Teen styles, thinner lenses, premium brands"},{"range":"14–17 years","label":"Teenage","desc":"Full adult frame styles with youth sizing"}],"safety":[{"e":"🛡️","t":"Impact Resistant","d":"Polycarbonate or Trivex lenses are 10× stronger than standard plastic — mandatory for children below 16."},{"e":"🔧","t":"Flexible Frames","d":"TR90 and memory metal frames bend without breaking — ideal for active children."},{"e":"🔵","t":"Blue Light Filter","d":"Recommended for school children who use tablets and computers for homework."},{"e":"🎨","t":"Fun Designs","d":"Bright colours, cartoon characters and patterns that children actually want to wear."},{"e":"⚙️","t":"Spring Hinges","d":"Hinges that flex outward reduce stress on the frame when children inevitably grab and bend them."},{"e":"📋","t":"Free Kids Eye Test","d":"Comprehensive children's eye test, free of charge, recommended annually from age 3."}]}$j$,35)
) as v(slug,title,subtitle,body,ord) on conflict (org_id, slug) do nothing;

-- >>> 20261125030000_clinical_website.sql
-- Clinical website content controlled by ERP Website Controller.
create table if not exists public.clinical_services (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id),
  slug text not null,
  title text not null,
  category text not null default 'Eye Examination',
  short_description text not null default '',
  description text not null default '',
  benefits jsonb not null default '[]'::jsonb,
  tests jsonb not null default '[]'::jsonb,
  icon text not null default '👁️',
  hero_image text,
  booking_label text not null default 'Book an Appointment',
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(org_id, slug)
);
create index if not exists clinical_services_org_active_order_idx on public.clinical_services(org_id,is_active,display_order);
alter table public.clinical_services enable row level security;
drop policy if exists clinical_services_public_read on public.clinical_services;
drop policy if exists clinical_services_staff_read on public.clinical_services;
drop policy if exists clinical_services_staff_insert on public.clinical_services;
drop policy if exists clinical_services_staff_update on public.clinical_services;
drop policy if exists clinical_services_staff_delete on public.clinical_services;
create policy clinical_services_public_read on public.clinical_services for select to anon,authenticated using (is_active and org_id=public.request_org());
create policy clinical_services_staff_read on public.clinical_services for select to authenticated using (org_id=public.current_org());
create policy clinical_services_staff_insert on public.clinical_services for insert to authenticated with check (org_id=public.current_org() and public.is_admin());
create policy clinical_services_staff_update on public.clinical_services for update to authenticated using (org_id=public.current_org() and public.is_admin()) with check (org_id=public.current_org());
create policy clinical_services_staff_delete on public.clinical_services for delete to authenticated using (org_id=public.current_org() and public.is_admin());
-- Seed starter clinical service data per tenant. Operators may edit/delete in Website Controller.
insert into public.clinical_services(org_id,slug,title,category,short_description,description,benefits,tests,icon,display_order)
select o.id,v.slug,v.title,v.category,v.short_description,v.description,v.benefits::jsonb,v.tests::jsonb,v.icon,v.ord
from public.organizations o cross join (values
('comprehensive-eye-examination','Comprehensive Eye Examination','Eye Examination','A complete assessment of vision and eye health.','Our comprehensive examination combines vision testing, refraction and eye-health screening to help understand your vision needs and recommend the next steps.','["Understand your current vision","Check refractive needs","Screen for common eye-health concerns","Receive personalised recommendations"]','["Visual acuity","Refraction","Binocular vision screening","Eye-health assessment"]','👁️',1),
('pediatric-eye-examination','Pediatric Eye Examination','Children’s Eye Care','Child-friendly vision and eye-health assessment.','A child-focused assessment designed around age, communication and visual development.','["Age-appropriate testing","Visual development review","Guidance for parents","Follow-up recommendations"]','["Visual acuity","Refraction as appropriate","Binocular vision screening","Eye-health assessment"]','🧒',2),
('myopia-management','Myopia Management Consultation','Myopia Management','Review progressing myopia and management options.','A consultation to review a child’s myopia, progression history and clinically appropriate management choices.','["Review myopia progression","Discuss evidence-based options","Personalised follow-up plan"]','["Refraction review","Visual habits review","Clinical suitability assessment"]','🔎',3),
('contact-lens-assessment','Contact Lens Assessment','Contact Lens Care','Assessment and guidance for contact lens wear.','Professional assessment for contact lens suitability, fitting, handling and care.','["Fitting guidance","Handling and hygiene education","Follow-up advice"]','["Suitability assessment","Fit evaluation","Handling instruction"]','🫧',4),
('binocular-vision-assessment','Binocular Vision Assessment','Binocular Vision','Assess how both eyes work together.','Assessment of visual comfort, alignment and coordination when clinically indicated.','["Visual comfort review","Coordination assessment","Recommendations and referral guidance"]','["Cover test","Binocular function","Near-point assessment as indicated"]','🎯',5),
('follow-up-examination','Follow-up Examination','Follow-up Care','Review symptoms, treatment or prescription changes.','Follow-up appointment to review your previous examination and progress.','["Review previous findings","Monitor changes","Update recommendations"]','["History review","Relevant repeat tests","Plan review"]','📋',6)
) v(slug,title,category,short_description,description,benefits,tests,icon,ord)
where not exists(select 1 from public.clinical_services s where s.org_id=o.id and s.slug=v.slug);
insert into public.site_pages(org_id,slug,kind,title,subtitle,body,display_order)
select o.id,'clinical-home','page','Power Eyes Clinical Care','Expert eye care for every stage of life',
'{"hero_title":"Your vision deserves expert care","hero_subtitle":"Clinical eye care, trusted optometrists and personalised guidance for the whole family.","hero_cta":"Book an Eye Examination","hero_cta_link":"/eye-test","secondary_cta":"Explore Clinical Services","secondary_cta_link":"/clinical-services","highlights":[{"title":"Expert optometrists","text":"Professional eye care and clear guidance."},{"title":"Family-focused","text":"Care designed for adults and children."},{"title":"Connected care","text":"Your clinical journey connects with PowerOS."}],"closing_title":"Your clinical care and optical store, together","closing_text":"Explore eye care services or visit our optical store for eyewear, lenses and accessories."}'::jsonb,0
from public.organizations o where not exists(select 1 from public.site_pages p where p.org_id=o.id and p.slug='clinical-home');

-- >>> 20261126000000_branch_read_wide_write_narrow.sql
-- Phase 1 RBAC: READ WIDE, WRITE NARROW.
--  * Customer-facing history (sales, lines, payments, lab, repairs, eye exams, stock availability) is READABLE across all
--    branches of the organisation, so Branch B can serve a customer who bought at Branch A.
--  * Writing is still limited to branches the user belongs to (home branch, permanent extra branches, or a temporary assignment).
--  * Branch-private money data (cashbook, expenses, day closing, purchases, credit notes, stock movements) stays branch-scoped.
--  * Staff can belong to several branches permanently (profile_branches), managed only through an admin RPC.

-- 1. Permanent multi-branch membership ---------------------------------------------------------------------------
create table if not exists profile_branches (
  profile_id uuid not null references profiles(id) on delete cascade,
  branch_id  uuid not null references branches(id) on delete cascade,
  org_id     uuid not null references organizations(id),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  primary key (profile_id, branch_id));
create index if not exists idx_profile_branches_branch on profile_branches (branch_id);
alter table profile_branches enable row level security;
drop policy if exists pb_sel on profile_branches;
create policy pb_sel on profile_branches for select to authenticated
  using (org_id = public.current_org() and (profile_id = auth.uid() or public.is_manager()));
revoke insert, update, delete on profile_branches from anon, authenticated;   -- writes only via set_profile_branches()

create or replace function public.can_access_branch(b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select exists (select 1 from branches br where br.id = b and br.org_id = p.org_id) and (
      p.role_key in ('owner', 'admin') or p.branch_id = b
      or exists (select 1 from profile_branches pb where pb.profile_id = p.id and pb.branch_id = b)
      or exists (select 1 from staff_assignments a where a.profile_id = p.id and a.branch_id = b
                 and a.revoked_at is null and a.starts_at <= now() and a.ends_at > now()))
    from profiles p where p.id = auth.uid() and p.is_approved and not p.deactivated), false) $$;

create or replace function public.set_profile_branches(p_profile uuid, p_branches uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare c profiles; t profiles; b uuid;
begin
  select * into c from profiles where id = auth.uid() and is_approved and not deactivated;
  if not found or c.role_key not in ('owner', 'admin') then raise exception 'Only an owner or admin can change branch access' using errcode = '42501'; end if;
  select * into t from profiles where id = p_profile and org_id = c.org_id;
  if not found then raise exception 'Staff member not found'; end if;
  if t.role_key in ('owner', 'admin') then raise exception 'Owners and admins already see every branch'; end if;
  foreach b in array coalesce(p_branches, '{}') loop
    if not exists (select 1 from branches where id = b and org_id = c.org_id and is_active) then raise exception 'Branch not in your organisation'; end if;
  end loop;
  delete from profile_branches where profile_id = p_profile and branch_id <> all (coalesce(p_branches, '{}'));
  insert into profile_branches (profile_id, branch_id, org_id) select p_profile, x, c.org_id from unnest(coalesce(p_branches, '{}')) x
    on conflict do nothing;
  insert into audit_log (org_id, user_id, table_name, action, new_data)
    values (c.org_id, auth.uid(), 'profile_branches', 'set', jsonb_build_object('profile', p_profile, 'branches', p_branches));
end $$;
revoke all on function public.set_profile_branches(uuid, uuid[]) from public, anon;
grant execute on function public.set_profile_branches(uuid, uuid[]) to authenticated;

-- 2. Cross-branch READ for customer history & stock availability ----------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['sales', 'lab_orders', 'repairs', 'eye_examinations', 'stock'] loop
    continue when to_regclass('public.' || t) is null;
    execute format('drop policy if exists %I on %I', t || '_rls_sel', t);
    execute format('create policy %I on %I for select to authenticated using (org_id = public.current_org())', t || '_rls_sel', t);
  end loop;
end $$;

-- 3. Child rows: readable with the parent, but WRITABLE only when the parent's branch is accessible --------------------
do $$
declare r record; chk text;
begin
  for r in select * from (values ('sale_lines', 'sale_id', 'sales'), ('payments', 'sale_id', 'sales'),
                                 ('repair_events', 'repair_id', 'repairs'), ('lab_events', 'lab_order_id', 'lab_orders')) v(t, fk, par) loop
    continue when to_regclass('public.' || r.t) is null;
    chk := format('org_id = public.current_org() and exists (select 1 from %I par where par.id = %I and public.can_access_branch(par.branch_id))', r.par, r.fk);
    execute format('drop policy if exists %I on %I', r.t || '_rls_ins', r.t);
    execute format('create policy %I on %I for insert to authenticated with check (%s)', r.t || '_rls_ins', r.t, chk);
    if r.t in ('sale_lines', 'payments') then
      execute format('drop policy if exists %I on %I', r.t || '_rls_upd', r.t);
      execute format('create policy %I on %I for update to authenticated using (%s) with check (%s)', r.t || '_rls_upd', r.t, chk, chk);
    end if;
  end loop;
end $$;

-- 4. "Customer from another branch" context for the POS banner. SECURITY INVOKER: it only reveals what RLS already allows.
create or replace function public.customer_branch_context(p_customer uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'branches_visited', (select count(distinct s.branch_id) from sales s where s.customer_id = p_customer),
    'sale_count',       (select count(*) from sales s where s.customer_id = p_customer),
    'lifetime_value',   (select coalesce(sum(s.grand_total), 0) from sales s where s.customer_id = p_customer),
    'last_sale',        (select jsonb_build_object('branch_id', s.branch_id, 'branch', b.name, 'at', s.created_at, 'amount', s.grand_total, 'mine', public.can_access_branch(s.branch_id))
                           from sales s join branches b on b.id = s.branch_id where s.customer_id = p_customer order by s.created_at desc limit 1)) $$;
grant execute on function public.customer_branch_context(uuid) to authenticated;

-- >>> 20261126010000_fix_place_sale_array_operator.sql
-- ─── Fix: place_sale uses an array `+` operator PostgreSQL does not have ────────────
--
-- Symptom: once sales.patient_customer_id is back-filled, pressing Pay in the POS
-- fails again, this time with
--   operator does not exist: uuid[] + uuid[]
-- for any bag containing a product or accessory, so orders still cannot be placed.
--
-- Cause: migration 0041_place_sale_restore.sql line 211 writes
--   v_product_ids := v_product_ids + array[v_pid];
-- PostgreSQL has no `+` for arrays — only `||` and array_append(). The statement is
-- reached once per product/accessory line of an order, so place_sale aborts and the
-- whole sale rolls back.
--
-- v_product_ids is written but never read anywhere in the function, so the line is
-- dead weight. It is corrected to `||` rather than deleted so the intent (accumulate
-- the products this sale touched) survives if someone starts reading it.
--
-- The patch is applied to whichever place_sale body is live rather than pasting a
-- fresh copy of the whole function: place_sale is rewritten by nine migrations and
-- by hand, and a pasted copy would silently revert any unrelated fix applied since.
-- Idempotent — a second run finds nothing to replace and does nothing.

do $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'place_sale' and p.prokind = 'f';

  if v_def is null then
    raise exception 'place_sale() not found in schema public';
  end if;

  if position('v_product_ids + array[v_pid]' in v_def) = 0 then
    return;   -- already fixed, or the line is gone: nothing to do
  end if;

  v_def := replace(v_def, 'v_product_ids + array[v_pid]', 'v_product_ids || array[v_pid]');
  execute rtrim(v_def, E'\n;');   -- pg_get_functiondef() trails a semicolon EXECUTE does not want
end $$;

-- >>> 20261126020000_product_costs.sql
-- Cost price is commercially sensitive: move it out of `products` (readable by every staff member) into a table that only
-- managers, admins and owners can read or write. Sales staff keep full access to everything else about a product.
create table if not exists product_costs (
  product_id uuid primary key references products(id) on delete cascade,
  org_id uuid not null default public.current_org() references organizations(id),
  cost_price numeric(10,2) check (cost_price is null or cost_price >= 0),
  updated_by uuid default auth.uid(), updated_at timestamptz not null default now());
alter table product_costs enable row level security;
create policy pc_sel on product_costs for select to authenticated using (org_id = public.current_org() and public.is_manager());
create policy pc_ins on product_costs for insert to authenticated with check (org_id = public.current_org() and public.is_manager());
create policy pc_upd on product_costs for update to authenticated using (org_id = public.current_org() and public.is_manager()) with check (org_id = public.current_org() and public.is_manager());
create policy pc_del on product_costs for delete to authenticated using (org_id = public.current_org() and public.is_manager());
-- A cost can only attach to a product of the same organisation.
create or replace function public.product_costs_guard() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from products p where p.id = new.product_id and p.org_id = new.org_id) then raise exception 'Product not in your organisation' using errcode = '42501'; end if;
  new.updated_at := now(); new.updated_by := auth.uid(); return new;
end $$;
drop trigger if exists trg_product_costs_guard on product_costs;
create trigger trg_product_costs_guard before insert or update on product_costs for each row execute function public.product_costs_guard();

do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'cost_price') then
    insert into product_costs (product_id, org_id, cost_price) select id, org_id, cost_price from products where cost_price is not null on conflict do nothing;
    alter table products drop column cost_price;
  end if;
end $$;

-- >>> 20261126030000_branch_overview.sql
-- Owner / manager dashboards. SECURITY INVOKER: every number respects row-level security, so a user can only ever
-- aggregate what they are allowed to read. Day boundaries use India time.
create or replace function public.branch_overview() returns table (
  branch_id uuid, branch text, today_sales numeric, today_orders int, month_sales numeric, month_orders int, month_collected numeric,
  low_stock int, open_repairs int, lab_pending int)
language sql stable security invoker set search_path = public as $$
  with d as (select (now() at time zone 'Asia/Kolkata')::date as today, date_trunc('month', now() at time zone 'Asia/Kolkata')::date as m0)
  select b.id, b.name,
    coalesce((select sum(s.grand_total) from sales s, d where s.branch_id = b.id and s.kind = 'order' and s.status <> 'cancelled' and (s.created_at at time zone 'Asia/Kolkata')::date = d.today), 0),
    (select count(*)::int from sales s, d where s.branch_id = b.id and s.kind = 'order' and s.status <> 'cancelled' and (s.created_at at time zone 'Asia/Kolkata')::date = d.today),
    coalesce((select sum(s.grand_total) from sales s, d where s.branch_id = b.id and s.kind = 'order' and s.status <> 'cancelled' and (s.created_at at time zone 'Asia/Kolkata')::date >= d.m0), 0),
    (select count(*)::int from sales s, d where s.branch_id = b.id and s.kind = 'order' and s.status <> 'cancelled' and (s.created_at at time zone 'Asia/Kolkata')::date >= d.m0),
    coalesce((select sum(s.paid_total) from sales s, d where s.branch_id = b.id and s.kind = 'order' and s.status <> 'cancelled' and (s.created_at at time zone 'Asia/Kolkata')::date >= d.m0), 0),
    (select count(*)::int from stock k where k.branch_id = b.id and k.reorder_level > 0 and k.qty <= k.reorder_level),
    (select count(*)::int from repairs r where r.branch_id = b.id and r.status in ('pending', 'in_progress')),
    (select count(*)::int from sales s where s.branch_id = b.id and s.kind = 'order' and s.status in ('lab_pending', 'in_workshop', 'qc'))
  from branches b where b.org_id = public.current_org() and b.is_active order by b.name $$;

-- Daily sales for the last N days (India time), one branch or all when p_branch is null.
create or replace function public.sales_trend(p_branch uuid default null, p_days int default 14) returns table (day date, amount numeric, orders int)
language sql stable security invoker set search_path = public as $$
  select g::date, coalesce(sum(s.grand_total), 0), count(s.id)::int
  from generate_series((now() at time zone 'Asia/Kolkata')::date - (least(greatest(p_days, 1), 90) - 1), (now() at time zone 'Asia/Kolkata')::date, interval '1 day') g
  left join sales s on s.kind = 'order' and s.status <> 'cancelled' and (s.created_at at time zone 'Asia/Kolkata')::date = g::date
       and (p_branch is null or s.branch_id = p_branch) and s.org_id = public.current_org()
  group by 1 order by 1 $$;
grant execute on function public.branch_overview() to authenticated;
grant execute on function public.sales_trend(uuid, int) to authenticated;

-- ITC summary that honours the branch switcher (null = all branches). SECURITY INVOKER respects RLS.
create or replace function public.itc_summary_scoped(p_branch uuid default null) returns table (
  period text, invoice_count int, total_purchases numeric, eligible_cgst numeric, eligible_sgst numeric, eligible_igst numeric, total_itc numeric, claimed_itc numeric)
language sql stable security invoker set search_path = public as $$
  select to_char(invoice_date, 'YYYY-MM'), count(*)::int, sum(grand_total)::numeric(14,2),
    sum(case when itc_eligible then cgst_amount else 0 end)::numeric(14,2), sum(case when itc_eligible then sgst_amount else 0 end)::numeric(14,2),
    sum(case when itc_eligible then igst_amount else 0 end)::numeric(14,2), sum(case when itc_eligible then cgst_amount + sgst_amount + igst_amount else 0 end)::numeric(14,2),
    sum(case when itc_claimed then cgst_amount + sgst_amount + igst_amount else 0 end)::numeric(14,2)
  from purchase_invoices where status != 'cancelled' and org_id = public.current_org() and (p_branch is null or branch_id = p_branch)
  group by 1 $$;
grant execute on function public.itc_summary_scoped(uuid) to authenticated;

-- >>> 20261127000000_fix_rbac_function_signatures.sql
-- Repair RBAC function signatures on databases where the earlier migrations
-- were partially applied or the invite_staff overloads both exist.

-- Drop both overloads first so future name-only GRANT/REVOKE statements cannot
-- be ambiguous. The canonical ERP API is the single-branch variant.
drop function if exists public.invite_staff(text, text, uuid[]);
drop function if exists public.invite_staff(text, text, uuid);

create function public.invite_staff(p_email text, p_role text, p_branch uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c profiles;
  v_id uuid;
  v_email text := lower(trim(p_email));
begin
  select * into c from profiles where id = auth.uid() and is_approved and not deactivated;
  if not found or c.role_key not in ('owner', 'admin') then
    raise exception 'Only owners and admins can invite staff' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if p_role not in ('admin', 'branch_manager', 'staff') then raise exception 'Invalid role'; end if;
  if c.role_key <> 'owner' and p_role = 'admin' then
    raise exception 'Only an owner can invite admins' using errcode = '42501';
  end if;
  if p_role in ('branch_manager', 'staff') and p_branch is null then raise exception 'Choose a branch'; end if;
  if p_branch is not null and not exists (
    select 1 from branches where id = p_branch and org_id = c.org_id and is_active
  ) then raise exception 'Branch not in your organisation'; end if;

  update staff_invitations set revoked_at = now()
  where org_id = c.org_id and lower(email) = v_email and accepted_at is null and revoked_at is null;
  insert into staff_invitations (org_id, email, role_key, branch_id)
  values (c.org_id, v_email, p_role, p_branch)
  returning id into v_id;
  return v_id;
end $$;

-- Existing deployments may have p_perm while others have p_permission. Drop
-- the exact signature first because PostgreSQL cannot rename input parameters
-- through CREATE OR REPLACE FUNCTION.
drop function if exists public.set_role_permission(text, text, boolean);
create function public.set_role_permission(p_role text, p_permission text, p_allowed boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Only owners and admins can change permissions' using errcode = '42501';
  end if;
  insert into role_permissions (org_id, role_key, permission, allowed)
  values (public.current_org(), p_role, p_permission, p_allowed)
  on conflict (org_id, role_key, permission)
  do update set allowed = excluded.allowed, updated_by = auth.uid(), updated_at = now();
end $$;

revoke execute on function public.invite_staff(text, text, uuid) from public, anon;
grant execute on function public.invite_staff(text, text, uuid) to authenticated;
revoke execute on function public.set_role_permission(text, text, boolean) from public, anon;
grant execute on function public.set_role_permission(text, text, boolean) to authenticated;

-- >>> 20261127010000_ops_permissions.sql
-- Phase 5b: more switchable permissions, enforced in the database.
-- transfers_approve: who may approve a stock transfer (default: branch managers). web_orders: who may move website orders along (default: managers).
create or replace function public.my_permissions() returns text[] language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(p), '{}') from unnest(array['finance_view', 'expenses', 'day_closing', 'catalogue_edit', 'transfers_approve', 'web_orders']) p where public.has_perm(p) $$;

create or replace function public.approve_transfer(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare t branch_transfers;
begin
  select * into t from branch_transfers where id = p_id and org_id = public.current_org() for update;
  if not found or t.status <> 'requested' then raise exception 'Transfer is not awaiting approval'; end if;
  if not (public.is_manager() and public.can_access_branch(t.from_branch) and public.has_perm('transfers_approve')) then raise exception 'You are not allowed to approve transfers from this branch' using errcode = '42501'; end if;
  if t.requested_by = auth.uid() and not public.is_admin() then raise exception 'You cannot approve your own request' using errcode = '42501'; end if;
  insert into stock_movements (org_id, branch_id, product_id, delta, reason, note) values (t.org_id, t.from_branch, t.product_id, -t.qty, 'transfer_out', 'Transfer ' || t.id);
  update branch_transfers set status = 'in_transit', approved_by = auth.uid(), approved_at = now() where id = t.id;
end $$;

-- Website orders: forward-only fulfilment steps, only for online-paid orders of a branch the caller can write to.
create or replace function public.advance_web_order(p_sale uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare s sales; rank constant text[] := array['lab_pending', 'in_workshop', 'qc', 'ready', 'delivered'];
begin
  if not public.has_perm('web_orders') then raise exception 'You are not allowed to manage website orders' using errcode = '42501'; end if;
  if p_status <> all (rank[2:5]) then raise exception 'Invalid status'; end if;
  select * into s from sales where id = p_sale and org_id = public.current_org() and kind = 'order' for update;
  if not found or not exists (select 1 from online_payments where sale_id = s.id) then raise exception 'Website order not found'; end if;
  if not public.can_access_branch(s.branch_id) then raise exception 'Not authorised for this branch' using errcode = '42501'; end if;
  if array_position(rank, s.status) is null or array_position(rank, p_status) <= array_position(rank, s.status) then raise exception 'Order cannot move to that status' ; end if;
  update sales set status = p_status, updated_at = now() where id = s.id;
end $$;
revoke execute on function public.advance_web_order from anon, public;
grant execute on function public.advance_web_order to authenticated;

-- >>> 20261128000000_data_driven_workflows.sql
-- Data-backed workflow foundations: priced checkout quotes, stock audits,
-- configurable operational permissions, and subscription entitlement records.

-- Quote snapshots created by the server before contacting Razorpay. Never expose
-- this table through anon/authenticated Data API roles.
create table if not exists public.checkout_quotes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  quote jsonb not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  razorpay_order_id text unique,
  status text not null default 'created' check (status in ('created','paid','consumed','expired','failed')),
  expires_at timestamptz not null default now() + interval '20 minutes',
  consumed_at timestamptz,
  sale_id uuid references public.sales(id),
  created_at timestamptz not null default now()
);
alter table public.checkout_quotes enable row level security;
revoke all on public.checkout_quotes from anon, authenticated;
grant select, insert, update, delete on public.checkout_quotes to service_role;
create index if not exists checkout_quotes_expiry on public.checkout_quotes(status, expires_at);
create unique index if not exists sales_idempotency_org_key on public.sales(org_id, idempotency_key) where idempotency_key is not null;

-- Physical cycle count with an immutable expected-stock snapshot and atomic approval.
create table if not exists public.stock_audit_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  title text not null check (length(trim(title)) between 2 and 120),
  brand_id uuid references public.brands(id),
  shelf_location text,
  status text not null default 'counting' check (status in ('counting','submitted','approved','cancelled')),
  started_by uuid not null default auth.uid() references public.profiles(id),
  submitted_at timestamptz,
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  check (approved_by is null or approved_by <> started_by)
);
create table if not exists public.stock_audit_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  session_id uuid not null references public.stock_audit_sessions(id) on delete cascade,
  product_id uuid not null references public.products(id),
  expected_qty integer not null check (expected_qty >= 0),
  counted_qty integer check (counted_qty is null or counted_qty >= 0),
  counted_by uuid references public.profiles(id),
  counted_at timestamptz,
  unique(session_id, product_id)
);
create unique index if not exists branches_id_org_unique on public.branches(id, org_id);
-- Every transition, branch and expected quantity is enforced by the database.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='public.stock_audit_sessions'::regclass and conname='stock_audit_branch_org_fk') then
    alter table public.stock_audit_sessions add constraint stock_audit_branch_org_fk foreign key (branch_id, org_id) references public.branches(id, org_id) not valid;
  end if;
end $$;
alter table public.stock_audit_sessions validate constraint stock_audit_branch_org_fk;
create or replace function public.guard_stock_audit_line() returns trigger
language plpgsql set search_path = public as $$
declare s public.stock_audit_sessions%rowtype;
begin
  select * into s from public.stock_audit_sessions where id = coalesce(new.session_id, old.session_id) for update;
  if not found or s.status <> 'counting' or s.org_id <> public.current_org() or not public.can_access_branch(s.branch_id) then
    raise exception 'Stock count is locked or not accessible' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.products p where p.id = new.product_id and p.org_id = s.org_id and p.status = 'active') then
      raise exception 'Product is not active in this organisation';
    end if;
    select qty into new.expected_qty from public.stock where org_id=s.org_id and branch_id=s.branch_id and product_id=new.product_id;
    new.expected_qty := coalesce(new.expected_qty,0);
    new.org_id := s.org_id;
  elsif tg_op = 'UPDATE' then
    if new.session_id <> old.session_id or new.product_id <> old.product_id or new.expected_qty <> old.expected_qty then
      raise exception 'Count line identity and expected quantity are immutable';
    end if;
    new.org_id := old.org_id;
    new.counted_by := auth.uid(); new.counted_at := now();
  end if;
  return coalesce(new, old);
end $$;

-- Session lifecycle and branch identity are enforced in the database so direct
-- table writes cannot bypass the submit/approve workflow or move a count.
create or replace function public.guard_stock_audit_session() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is null or new.org_id <> public.current_org() or new.started_by <> auth.uid()
       or new.status <> 'counting' or new.submitted_at is not null
       or new.approved_by is not null or new.approved_at is not null
       or not public.has_perm('stock_audit') or not public.can_access_branch(new.branch_id) then
      raise exception 'Invalid or unauthorised stock audit session' using errcode='42501';
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id or new.org_id is distinct from old.org_id
       or new.branch_id is distinct from old.branch_id or new.title is distinct from old.title
       or new.brand_id is distinct from old.brand_id or new.shelf_location is distinct from old.shelf_location
       or new.started_by is distinct from old.started_by or new.created_at is distinct from old.created_at then
      raise exception 'Stock audit identity and scope are immutable';
    end if;
    if old.status = 'counting' and new.status = 'submitted' then
      if auth.uid() <> old.started_by or not public.has_perm('stock_audit')
         or exists (select 1 from public.stock_audit_lines where session_id=old.id and counted_qty is null) then
        raise exception 'Every line must be counted by the session owner before submission' using errcode='42501';
      end if;
      new.submitted_at := now(); new.approved_by := null; new.approved_at := null;
    elsif old.status = 'submitted' and new.status = 'approved' then
      if auth.uid() is null or auth.uid() = old.started_by or not public.is_manager()
         or not public.has_perm('stock_audit') or new.approved_by is distinct from auth.uid() then
        raise exception 'Only another authorised manager can approve this stock count' using errcode='42501';
      end if;
      new.approved_at := now();
    else
      raise exception 'Invalid stock audit state transition';
    end if;
    return new;
  end if;
  raise exception 'Stock audit sessions cannot be deleted';
end $$;

do $$
declare definition text; needle text := $n$if v_idem is not null and v_idem <> '' then$n$;
begin
  select pg_get_functiondef('public.place_sale(jsonb)'::regprocedure) into definition;
  if position('pg_advisory_xact_lock(hashtextextended(v_org::text || v_idem, 0))' in definition) = 0 then
    if position(needle in definition) = 0 then raise exception 'Could not locate place_sale idempotency guard'; end if;
    definition := replace(definition, needle, needle || E'\n    perform pg_advisory_xact_lock(hashtextextended(v_org::text || v_idem, 0));');
    execute definition;
  end if;
end $$;

do $$
declare definition text;
begin
  select pg_get_functiondef('public.place_sale(jsonb)'::regprocedure) into definition;
  definition := replace(definition, 'where org_id = public.current_org() and key = ''gst_enabled''', 'where org_id = v_org and key = ''gst_enabled''');
  definition := replace(definition, 'where org_id = public.current_org() and key = ''lab_lead_days''', 'where org_id = v_org and key = ''lab_lead_days''');
  if position('where org_id = v_org and key = ''gst_enabled''' in definition) = 0 or position('where org_id = v_org and key = ''lab_lead_days''' in definition) = 0 then
    raise exception 'Could not bind storefront sale settings to the quote organisation';
  end if;
  execute definition;
end $$;
drop trigger if exists trg_stock_audit_line_guard on public.stock_audit_lines;
create trigger trg_stock_audit_line_guard before insert or update or delete on public.stock_audit_lines for each row execute function public.guard_stock_audit_line();
alter table public.stock_audit_sessions enable row level security;
alter table public.stock_audit_lines enable row level security;
drop policy if exists stock_audit_session_read on public.stock_audit_sessions;
create policy stock_audit_session_read on public.stock_audit_sessions for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));
drop policy if exists stock_audit_session_insert on public.stock_audit_sessions;
create policy stock_audit_session_insert on public.stock_audit_sessions for insert to authenticated
  with check (org_id = public.current_org() and public.can_access_branch(branch_id) and started_by = auth.uid() and public.has_perm('stock_audit'));
drop policy if exists stock_audit_session_update on public.stock_audit_sessions;
create policy stock_audit_session_update on public.stock_audit_sessions for update to authenticated
  using (org_id = public.current_org() and started_by = auth.uid() and status = 'counting' and public.can_access_branch(branch_id) and public.has_perm('stock_audit'))
  with check (org_id = public.current_org() and started_by = auth.uid() and status in ('counting','submitted') and public.can_access_branch(branch_id) and public.has_perm('stock_audit'));
drop policy if exists stock_audit_line_read on public.stock_audit_lines;
create policy stock_audit_line_read on public.stock_audit_lines for select to authenticated
  using (org_id = public.current_org() and exists (select 1 from public.stock_audit_sessions s where s.id = session_id and public.can_access_branch(s.branch_id)));
drop policy if exists stock_audit_line_write on public.stock_audit_lines;
create policy stock_audit_line_write on public.stock_audit_lines for all to authenticated
  using (org_id = public.current_org() and public.has_perm('stock_audit') and exists (select 1 from public.stock_audit_sessions s where s.id = session_id and s.started_by = auth.uid() and s.status = 'counting' and public.can_access_branch(s.branch_id)))
  with check (org_id = public.current_org() and public.has_perm('stock_audit') and exists (select 1 from public.stock_audit_sessions s where s.id = session_id and s.started_by = auth.uid() and s.status = 'counting' and public.can_access_branch(s.branch_id)));
grant select, insert, update on public.stock_audit_sessions to authenticated;
grant select, insert, update on public.stock_audit_lines to authenticated;
drop trigger if exists trg_stock_audit_session_guard on public.stock_audit_sessions;
create trigger trg_stock_audit_session_guard before insert or update or delete on public.stock_audit_sessions for each row execute function public.guard_stock_audit_session();
drop trigger if exists trg_stock_audit_session_audit on public.stock_audit_sessions;
create trigger trg_stock_audit_session_audit after insert or update or delete on public.stock_audit_sessions for each row execute function public.audit_row();
drop trigger if exists trg_stock_audit_line_audit on public.stock_audit_lines;
create trigger trg_stock_audit_line_audit after insert or update or delete on public.stock_audit_lines for each row execute function public.audit_row();

create or replace function public.start_stock_audit(p_branch uuid, p_title text, p_products uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_session uuid; v_org uuid := public.current_org();
begin
  if auth.uid() is null or v_org is null or not public.has_perm('stock_audit') or not public.can_access_branch(p_branch) then
    raise exception 'Not authorised to start a stock count' using errcode='42501';
  end if;
  if length(trim(p_title)) not between 2 and 120 or coalesce(array_length(p_products,1),0) not between 1 and 2000 then raise exception 'Enter a title and at least one product'; end if;
  if exists (select 1 from unnest(p_products) x group by x having count(*) > 1) then raise exception 'Duplicate products in stock count'; end if;
  if exists (select 1 from unnest(p_products) x left join products p on p.id=x and p.org_id=v_org and p.status='active' where p.id is null) then raise exception 'One or more products are unavailable'; end if;
  insert into stock_audit_sessions(org_id,branch_id,title,started_by) values(v_org,p_branch,trim(p_title),auth.uid()) returning id into v_session;
  insert into stock_audit_lines(org_id,session_id,product_id,expected_qty)
    select v_org,v_session,p.id,coalesce(k.qty,0) from products p left join stock k on k.product_id=p.id and k.branch_id=p_branch
    where p.id=any(p_products) and p.org_id=v_org;
  return v_session;
end $$;
revoke all on function public.start_stock_audit(uuid,text,uuid[]) from public, anon;
grant execute on function public.start_stock_audit(uuid,text,uuid[]) to authenticated;

-- Add a dedicated stock movement reason while preserving any existing check name.
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.stock_movements'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%reason%' loop
    execute format('alter table public.stock_movements drop constraint %I', c.conname);
  end loop;
  alter table public.stock_movements add constraint stock_movements_reason_check
    check (reason in ('opening','purchase','sale','return','adjustment','damage','transfer_in','transfer_out','audit'));
end $$;

create or replace function public.approve_stock_audit(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.stock_audit_sessions%rowtype; l record; v_delta integer; v_current integer;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into s from public.stock_audit_sessions where id = p_session for update;
  if not found or s.org_id <> public.current_org() or not public.can_access_branch(s.branch_id) then raise exception 'Stock audit not found' using errcode = '42501'; end if;
  if not (public.is_manager() and public.has_perm('stock_audit')) then raise exception 'Only an authorised manager can approve a stock audit' using errcode = '42501'; end if;
  if s.started_by = auth.uid() then raise exception 'The person who started a count cannot approve it' using errcode = '42501'; end if;
  if s.status <> 'submitted' then raise exception 'Only submitted stock counts can be approved'; end if;
  if exists (select 1 from public.stock_audit_lines where session_id = p_session and counted_qty is null) then raise exception 'Every line must have a counted quantity'; end if;
  for l in select * from public.stock_audit_lines where session_id = p_session loop
    insert into public.stock(org_id,branch_id,product_id,qty) values(s.org_id,s.branch_id,l.product_id,0) on conflict(branch_id,product_id) do nothing;
    select qty into v_current from public.stock where org_id=s.org_id and branch_id=s.branch_id and product_id=l.product_id for update;
    v_delta := l.counted_qty - v_current;
    if v_delta = 0 then continue; end if;
    insert into public.stock_movements(org_id, branch_id, product_id, delta, reason, note, created_by)
    values (s.org_id, s.branch_id, l.product_id, v_delta, 'audit', 'Cycle count ' || left(s.id::text, 8) || '; snapshot variance ' || (l.counted_qty-l.expected_qty), auth.uid());
  end loop;
  update public.stock_audit_sessions set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_session;
  insert into public.audit_log(org_id, user_id, table_name, row_id, action, new_data)
  values (s.org_id, auth.uid(), 'stock_audit_sessions', p_session, 'APPROVE', jsonb_build_object('branch_id',s.branch_id,'line_count',(select count(*) from public.stock_audit_lines where session_id=p_session)));
end $$;
revoke all on function public.approve_stock_audit(uuid) from public, anon;
grant execute on function public.approve_stock_audit(uuid) to authenticated;

-- One transaction for an examination and its optional generated prescription.
create or replace function public.save_eye_examination(p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid:=public.current_org(); v_user uuid:=auth.uid(); v_customer uuid; v_appt uuid; v_branch uuid; v_rx uuid; v_exam uuid; v_row public.eye_examinations%rowtype; v_valid date;
begin
  if v_org is null or v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  v_customer := (p_data->>'customer_id')::uuid;
  v_appt := nullif(p_data->>'appointment_id','')::uuid;
  if not exists(select 1 from customers where id=v_customer and org_id=v_org) then raise exception 'Customer not found' using errcode='42501'; end if;
  if v_appt is not null then
    select branch_id into v_branch from appointments where id=v_appt and org_id=v_org and customer_id=v_customer;
    if not found then raise exception 'Appointment not found for this customer'; end if;
  else
    v_branch := nullif(p_data->>'branch_id','')::uuid;
  end if;
  if v_branch is null or not public.can_access_branch(v_branch) then raise exception 'No access to examination branch' using errcode='42501'; end if;
  if nullif(p_data->>'od_sph','') is not null or nullif(p_data->>'os_sph','') is not null then
    v_valid := current_date + make_interval(months => greatest(1,least(60,coalesce(nullif(p_data->>'next_review_months','')::int,24))));
    insert into prescriptions(org_id,branch_id,customer_id,rx_type,od_sph,od_cyl,od_axis,od_add,os_sph,os_cyl,os_axis,os_add,pd_far,pd_near,rx_date,valid_till,examined_by,remarks)
    values(v_org,v_branch,v_customer,coalesce(nullif(p_data->>'rx_type',''),'single_vision'),nullif(p_data->>'od_sph','')::numeric,nullif(p_data->>'od_cyl','')::numeric,nullif(p_data->>'od_axis','')::int,nullif(p_data->>'od_add','')::numeric,nullif(p_data->>'os_sph','')::numeric,nullif(p_data->>'os_cyl','')::numeric,nullif(p_data->>'os_axis','')::int,nullif(p_data->>'os_add','')::numeric,nullif(p_data->>'pd_far','')::numeric,nullif(p_data->>'pd_near','')::numeric,now(),v_valid,coalesce(nullif(p_data->>'examiner_name',''),'Staff'),p_data->>'notes') returning id into v_rx;
  end if;
  select jsonb_populate_record(null::public.eye_examinations, p_data || jsonb_build_object('id',gen_random_uuid(),'org_id',v_org,'branch_id',v_branch,'prescription_id',v_rx,'created_at',now(),'updated_at',now())) into v_row;
  insert into public.eye_examinations select v_row.* returning id into v_exam;
  if v_appt is not null then update appointments set status='completed',updated_at=now() where id=v_appt and org_id=v_org; end if;
  return v_exam;
end $$;
revoke all on function public.save_eye_examination(jsonb) from public, anon;
grant execute on function public.save_eye_examination(jsonb) to authenticated;
drop trigger if exists trg_eye_examination_audit on public.eye_examinations;
create trigger trg_eye_examination_audit after insert or update or delete on public.eye_examinations for each row execute function public.audit_row();

-- Expand the configurable role permissions already used by Staff.
-- Older installs may still have the original dotted permission catalogue and
-- a role_permissions table without its later `allowed` field. Normalize both
-- layouts before installing the current permission keys.
create table if not exists public.permission_catalog (
  key text primary key, description text not null, default_roles text[] not null default '{}'
);
insert into public.permission_catalog(key,description,default_roles) values
  ('finance_view','View finance, cashbook and purchase invoices','{branch_manager}'),
  ('expenses','Record expenses','{branch_manager}'),
  ('day_closing','Close the day and reconcile cash','{branch_manager}'),
  ('catalogue_edit','Edit the product catalogue','{branch_manager}'),
  ('reports_view','View reports','{branch_manager}'),
  ('crm_manage','Manage CRM automation','{branch_manager}'),
  ('discount_override','Override staff discount limits','{branch_manager}'),
  ('stock_adjust','Adjust stock manually','{branch_manager}'),
  ('purchases_manage','Create and receive purchase orders','{branch_manager}'),
  ('stock_audit','Run and approve stock counts','{branch_manager}'),
  ('transfers_approve','Approve branch stock transfers','{branch_manager}'),
  ('web_orders','Manage online order fulfilment','{branch_manager}'),
  ('credit_notes.issue','Issue credit notes and refunds','{branch_manager}')
on conflict(key) do update set description=excluded.description, default_roles=excluded.default_roles;
alter table public.permission_catalog enable row level security;
drop policy if exists pc_read on public.permission_catalog;
create policy pc_read on public.permission_catalog for select to authenticated using (public.current_org() is not null);
revoke insert,update,delete on public.permission_catalog from anon,authenticated;
grant select on public.permission_catalog to authenticated;

alter table public.role_permissions add column if not exists allowed boolean not null default true;
alter table public.role_permissions add column if not exists updated_by uuid default auth.uid();
alter table public.role_permissions add column if not exists updated_at timestamptz not null default now();
alter table public.role_permissions enable row level security;
drop policy if exists roleperm_sel on public.role_permissions;
create policy roleperm_sel on public.role_permissions for select to authenticated using (org_id=public.current_org());
revoke insert,update,delete on public.role_permissions from anon,authenticated;
grant select on public.role_permissions to authenticated;
alter table public.role_permissions drop constraint if exists role_permissions_permission_check;
-- Migrate legacy permission strings, first keeping the stricter value if an
-- organisation already has both the legacy and current form.
update public.role_permissions current_row set allowed = current_row.allowed and legacy.allowed
from public.role_permissions legacy
where legacy.org_id=current_row.org_id and legacy.role_key=current_row.role_key
  and case legacy.permission when 'finance.view' then 'finance_view' when 'finance.manage' then 'day_closing'
    when 'expenses.manage' then 'expenses' when 'purchases.manage' then 'purchases_manage' end = current_row.permission;
delete from public.role_permissions legacy using public.role_permissions current_row
where legacy.org_id=current_row.org_id and legacy.role_key=current_row.role_key
  and case legacy.permission when 'finance.view' then 'finance_view' when 'finance.manage' then 'day_closing'
    when 'expenses.manage' then 'expenses' when 'purchases.manage' then 'purchases_manage' end = current_row.permission;
update public.role_permissions set permission = case permission
  when 'finance.view' then 'finance_view' when 'finance.manage' then 'day_closing'
  when 'expenses.manage' then 'expenses' when 'purchases.manage' then 'purchases_manage' else permission end
where permission in ('finance.view','finance.manage','expenses.manage','purchases.manage');
-- Every role_permissions value has just been rewritten to the current names, so
-- nothing references the dotted keys any more. Retiring them from the catalogue
-- stops the default-role cross join below from seeding rows the new check
-- constraint rejects, and stops set_role_permission() offering names the column
-- can no longer store.
delete from public.permission_catalog
where key in ('finance.view','finance.manage','expenses.manage','purchases.manage');
alter table public.role_permissions add constraint role_permissions_permission_check
  check (permission in ('finance_view','expenses','day_closing','catalogue_edit','reports_view','crm_manage','discount_override','stock_adjust','purchases_manage','stock_audit','transfers_approve','web_orders','credit_notes.issue'));
insert into public.role_permissions(org_id,role_key,permission,allowed)
select o.id, r, c.key, true from public.organizations o
cross join public.permission_catalog c cross join lateral unnest(c.default_roles) r
where r in ('branch_manager','staff')
on conflict(org_id,role_key,permission) do nothing;
create or replace function public.has_permission(p text) returns boolean
language sql stable security definer set search_path=public as $$
  select public.has_perm(case p when 'finance.view' then 'finance_view' when 'finance.manage' then 'day_closing'
    when 'expenses.manage' then 'expenses' when 'purchases.manage' then 'purchases_manage' else p end)
$$;
create or replace function public.set_role_permission(p_role text, p_permission text, p_allowed boolean) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'Only owners and admins can change permissions' using errcode='42501'; end if;
  if p_role not in ('branch_manager','staff') or p_allowed is null or not exists(select 1 from public.permission_catalog where key=p_permission) then
    raise exception 'Invalid role permission';
  end if;
  insert into public.role_permissions(org_id,role_key,permission,allowed)
  values(public.current_org(),p_role,p_permission,p_allowed)
  on conflict(org_id,role_key,permission) do update set allowed=excluded.allowed,updated_by=auth.uid(),updated_at=now();
end $$;
revoke execute on function public.set_role_permission(text,text,boolean) from public,anon;
grant execute on function public.set_role_permission(text,text,boolean) to authenticated;
create or replace function public.my_permissions() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p), '{}') from unnest(array['finance_view','expenses','day_closing','catalogue_edit','reports_view','crm_manage','discount_override','stock_adjust','purchases_manage','stock_audit','transfers_approve','web_orders','credit_notes.issue']) p where public.has_perm(p)
$$;

-- Billing foundation only: no plan amounts or live subscription are invented here.
create table if not exists public.billing_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  active boolean not null default false,
  price_minor bigint check (price_minor is null or price_minor >= 0),
  currency text not null default 'INR',
  interval text not null default 'month' check (interval in ('month','year')),
  entitlements jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.org_subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  plan_id uuid references public.billing_plans(id),
  status text not null default 'inactive' check (status in ('inactive','trialing','active','past_due','cancelled')),
  provider text check (provider is null or provider = 'razorpay'),
  provider_subscription_id text unique,
  current_period_start timestamptz, current_period_end timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.billing_plans enable row level security;
alter table public.org_subscriptions enable row level security;
revoke all on public.billing_plans, public.org_subscriptions from anon, authenticated;
grant select on public.billing_plans to authenticated;
grant select, insert, update on public.org_subscriptions to service_role;

-- Keep importer supplied SKU values (including the database sample catalogue).
-- Products without an SKU still receive the existing sequence generated value.
create or replace function public.products_before() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if tg_op = 'INSERT' then
    new.sku := coalesce(nullif(trim(new.sku), ''), public.next_code(new.org_id, 'sku_' || new.kind,
      case new.kind when 'frame' then 'FRM-' when 'sunglass' then 'SUN-' when 'contact_lens' then 'CL-' else 'ACC-' end));
    new.barcode := coalesce(nullif(new.barcode, ''), new.sku);
  else
    new.sku := old.sku;
    new.updated_at := now();
  end if;
  return new;
end $$;

create index if not exists stock_audit_branch_status on public.stock_audit_sessions(org_id, branch_id, status, created_at desc);
create index if not exists stock_audit_lines_session on public.stock_audit_lines(session_id);

-- CRM messages inherit the customer's home branch for switcher filtering.
alter table public.whatsapp_log add column if not exists branch_id uuid references public.branches(id);
update public.whatsapp_log w set branch_id=c.branch_id from public.customers c where c.id=w.customer_id and w.branch_id is null;
create or replace function public.set_whatsapp_log_branch() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.branch_id is null and new.customer_id is not null then select branch_id into new.branch_id from public.customers where id=new.customer_id and org_id=new.org_id; end if;
  return new;
end $$;
drop trigger if exists trg_whatsapp_log_branch on public.whatsapp_log;
create trigger trg_whatsapp_log_branch before insert on public.whatsapp_log for each row execute function public.set_whatsapp_log_branch();
create index if not exists whatsapp_log_branch_sent on public.whatsapp_log(org_id,branch_id,sent_at desc);
drop policy if exists wa_log_branch_scope on public.whatsapp_log;
create policy wa_log_branch_scope on public.whatsapp_log as restrictive for all to authenticated
  using (branch_id is null or public.can_access_branch(branch_id))
  with check (branch_id is null or public.can_access_branch(branch_id));

create table if not exists public.catalogue_sample_templates (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('frame','sunglass','contact_lens','accessory')),
  brand text not null, model text not null, sku text not null,
  gender text not null, mrp numeric(10,2) not null, selling_price numeric(10,2) not null,
  tax_pct numeric(4,1) not null, cost_price numeric(10,2) not null,
  unique(kind, sku)
);
alter table public.catalogue_sample_templates enable row level security;
drop policy if exists catalogue_sample_templates_read on public.catalogue_sample_templates;
create policy catalogue_sample_templates_read on public.catalogue_sample_templates for select to authenticated using (true);
grant select on public.catalogue_sample_templates to authenticated;
insert into public.catalogue_sample_templates(kind,brand,model,sku,gender,mrp,selling_price,tax_pct,cost_price) values
 ('frame','Sample Studio','Acetate Round Black','DEMO-FRM-001','unisex',2499,1999,5,900),
 ('frame','Sample Studio','Metal Rectangle Gunmetal','DEMO-FRM-002','men',2999,2399,5,1120),
 ('frame','Sample Studio','Lightweight Oval Rose','DEMO-FRM-003','women',3299,2699,5,1250),
 ('sunglass','Sunline','Aviator Gold Green','DEMO-SUN-001','unisex',3499,2799,5,1320),
 ('sunglass','Sunline','Wayfarer Black Polarized','DEMO-SUN-002','men',3999,3199,5,1550),
 ('sunglass','Sunline','Cat Eye Tortoise','DEMO-SUN-003','women',3799,2999,5,1440),
 ('contact_lens','ClearView','Monthly Clear 3 Pack','DEMO-CL-001','unisex',999,799,12,390),
 ('contact_lens','ClearView','Daily Comfort 30 Pack','DEMO-CL-002','unisex',1899,1599,12,820),
 ('contact_lens','ClearView','Monthly Toric 3 Pack','DEMO-CL-003','unisex',1599,1299,12,640),
 ('accessory','OptiCare','Microfiber Cleaning Kit','DEMO-ACC-001','unisex',299,199,18,65),
 ('accessory','OptiCare','Hard Case Navy','DEMO-ACC-002','unisex',399,249,18,90),
 ('accessory','OptiCare','Anti Fog Lens Spray','DEMO-ACC-003','unisex',349,229,18,80)
on conflict(kind,sku) do nothing;

-- Only the trusted server can invoke the storefront channel. It is the sole
-- channel allowed to apply catalogue-backed coupon discounts beyond staff caps.
do $$
declare definition text; original text := $old$if v_disc > v_maxdisc and coalesce(v_role,'') not in ('owner','admin') then$old$;
begin
  select pg_get_functiondef('public.place_sale(jsonb)'::regprocedure) into definition;
  if definition is null then raise exception 'place_sale(jsonb) is required before this migration'; end if;
  if position($check$p->>'channel' = 'storefront'$check$ in definition) = 0 then
    definition := replace(definition, original,
      $new$if v_disc > v_maxdisc and coalesce(v_role,'') not in ('owner','admin') and not public.has_perm('discount_override') and not (auth.uid() is null and p->>'channel' = 'storefront') then$new$);
    if position($check$p->>'channel' = 'storefront'$check$ in definition) = 0 then
      raise exception 'Could not patch the discount guard in place_sale(jsonb)';
    end if;
    execute definition;
  end if;
end $$;
revoke all on function public.place_sale(jsonb) from public, anon;
grant execute on function public.place_sale(jsonb) to authenticated, service_role;

-- >>> 20261128010000_website_orders_visibility.sql
-- Website orders used to be identified by "has an online_payments row".
-- That hid them in two ways:
--   1. ERP staff have no SELECT policy on online_payments (only the paying
--      customer can read their own receipt), so the queue was always empty.
--   2. "Pay at store" / COD website orders never create an online payment,
--      so they could not appear even with the policy fixed.
-- place_sale already receives p->>'channel' from the storefront but never
-- stored it. Persist it and make it the single source of truth.

alter table public.sales
  add column if not exists channel text not null default 'counter';

do $$
begin
  alter table public.sales drop constraint if exists sales_channel_check;
  alter table public.sales add constraint sales_channel_check
    check (channel in ('counter', 'storefront'));
end $$;

comment on column public.sales.channel is
  'Order origin: counter = ERP/POS, storefront = placed on the website.';

-- Backfill website orders created before this column existed.
update public.sales
   set channel = 'storefront'
 where coalesce(notes, '') ilike 'Online order.%'
   and channel = 'counter';

CREATE OR REPLACE FUNCTION public.place_sale(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_call_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_service boolean := v_call_role = 'service_role' or current_user in ('service_role', 'postgres');
  v_session_org uuid := public.current_org();
  v_requested_org uuid := case
    when p->>'org_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then (p->>'org_id')::uuid
  end;
  v_org uuid := coalesce(v_session_org, case when v_service then v_requested_org else null end);
  v_kind text := p->>'kind';
  v_cust uuid := (p->>'customer_id')::uuid;
  v_branch uuid := (p->>'branch_id')::uuid;
  v_rx_id uuid := nullif(coalesce(p->>'prescription_id', ''), '')::uuid;
  v_coupon_id uuid := case
    when p->>'coupon_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then (p->>'coupon_id')::uuid
  end;
  v_coupon coupons%rowtype;
  v_coupon_discount numeric;
  v_qid uuid := nullif(coalesce(p->>'quotation_id', ''), '')::uuid;
  v_rx jsonb;
  v_rx_required boolean := false;
  v_role text;
  v_maxdisc numeric;
  v_gst boolean;
  v_lead int;
  v_quote_days int;
  v_supply_type text;
  v_default_supply text;
  v_state_of_supply text;
  v_recipient_gstin text := nullif(trim(coalesce(p->>'recipient_gstin', '')), '');
  v_idem uuid := nullif(nullif(p->>'idempotency_key', ''), '')::uuid;
  v_id uuid;
  v_code text;
  v_lid uuid;
  l jsonb;
  n int := 0;
  v_type text;
  v_qty int;
  v_disc numeric;
  v_unit numeric;
  v_tax numeric;
  v_desc text;
  v_det text;
  v_hsn text;
  v_pmode text;
  v_taxable numeric;
  v_tax_amt numeric;
  v_cgst_p numeric;
  v_sgst_p numeric;
  v_igst_p numeric;
  v_cgst_a numeric;
  v_sgst_a numeric;
  v_igst_a numeric;
  v_tot numeric;
  v_sub numeric := 0;
  v_grand numeric := 0;
  v_taxable_tot numeric := 0;
  v_cgst_tot numeric := 0;
  v_sgst_tot numeric := 0;
  v_igst_tot numeric := 0;
  v_lab boolean := false;
  v_pkind text;
  v_fdesc text;
  v_fpid uuid;
  v_pid uuid;
  v_have int;
  v_pkg lens_packages%rowtype;
  v_opts uuid[];
  v_optsum numeric;
  v_optnames text;
  v_pay numeric := coalesce((p->'payment'->>'amount')::numeric, 0);
begin
  if v_session_org is not null and v_requested_org is not null and v_requested_org <> v_session_org then
    raise exception 'Organisation mismatch';
  end if;
  if v_org is null then
    if v_service then
      raise exception 'An organisation is required for storefront sales';
    end if;
    raise exception 'Only approved staff can create sales';
  end if;
  if v_kind not in ('quotation', 'order') then raise exception 'Unknown sale type'; end if;

  -- Resolve org settings without depending on an unapplied settings migration.
  v_gst := coalesce((
    select (s.value #>> '{}')::boolean from public.org_settings s
    where s.org_id = v_org and s.key in ('tax.gst_enabled', 'gst_enabled')
    order by case when s.key = 'tax.gst_enabled' then 0 else 1 end limit 1
  ), true);
  v_lead := least(365, greatest(1, coalesce((
    select (s.value #>> '{}')::int from public.org_settings s
    where s.org_id = v_org and s.key in ('lab.lead_days', 'lab_lead_days')
    order by case when s.key = 'lab.lead_days' then 0 else 1 end limit 1
  ), 5)));
  v_quote_days := least(365, greatest(1, coalesce((
    select (s.value #>> '{}')::int from public.org_settings s
    where s.org_id = v_org and s.key in ('sales.quote_valid_days', 'quotation_valid_days')
    order by case when s.key = 'sales.quote_valid_days' then 0 else 1 end limit 1
  ), 14)));
  v_maxdisc := least(100, greatest(0, coalesce((
    select (s.value #>> '{}')::numeric from public.org_settings s
    where s.org_id = v_org and s.key in ('sales.max_discount_pct', 'max_staff_discount_pct')
    order by case when s.key = 'sales.max_discount_pct' then 0 else 1 end limit 1
  ), 10)));
  v_default_supply := case
    when coalesce((
      select s.value #>> '{}' from public.org_settings s
      where s.org_id = v_org and s.key in ('tax.default_supply_type', 'default_supply_type')
      order by case when s.key = 'tax.default_supply_type' then 0 else 1 end limit 1
    ), 'intrastate') = 'interstate' then 'interstate'
    else 'intrastate'
  end;
  v_supply_type := case when p->>'supply_type' in ('intrastate', 'interstate') then p->>'supply_type' else v_default_supply end;
  v_state_of_supply := coalesce(
    nullif(p->>'state_of_supply', ''),
    (select nullif(s.value #>> '{}', '') from public.org_settings s
      where s.org_id = v_org and s.key in ('tax.default_state_of_supply', 'default_state_of_supply')
      order by case when s.key = 'tax.default_state_of_supply' then 0 else 1 end limit 1),
    'Tamil Nadu'
  );

  -- Replay: return the original sale instead of creating a second one.
  if v_idem is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_org::text || v_idem, 0));
    select id, code into v_id, v_code
      from sales where org_id = v_org and idempotency_key = v_idem limit 1;
    if v_id is not null then
      return jsonb_build_object('id', v_id, 'code', v_code, 'idempotent', true);
    end if;
  end if;

  select role_key into v_role from profiles where id = auth.uid();

  if not exists (select 1 from customers where id = v_cust and org_id = v_org) then
    raise exception 'Choose a customer';
  end if;
  if not exists (select 1 from branches where id = v_branch and org_id = v_org) then
    raise exception 'Choose a branch';
  end if;
  if v_rx_id is not null then
    select to_jsonb(r) into v_rx from prescriptions r
      where r.id = v_rx_id and r.customer_id = v_cust and r.org_id = v_org;
    if v_rx is null then raise exception 'That prescription does not belong to this customer'; end if;
  elsif p->'prescription_snapshot' is not null then
    if jsonb_typeof(p->'prescription_snapshot') <> 'object' then
      raise exception 'Invalid prescription snapshot';
    end if;
    v_rx := p->'prescription_snapshot';
  end if;
  if v_qid is not null and not exists (
    select 1 from sales
    where id = v_qid and org_id = v_org and kind = 'quotation' and status in ('draft', 'sent')
  ) then raise exception 'That quotation can no longer be converted'; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]'::jsonb)) = 0 then
    raise exception 'Add at least one item';
  end if;

  begin
    insert into sales (org_id, branch_id, kind, customer_id, prescription_id, rx_snapshot, source_quotation_id,
      status, notes, gst_applied, supply_type, state_of_supply, recipient_gstin, valid_until, idempotency_key, channel)
    values (v_org, v_branch, v_kind, v_cust, v_rx_id, v_rx, v_qid, 'draft', nullif(p->>'notes', ''),
      v_gst, v_supply_type, v_state_of_supply, v_recipient_gstin,
      case when v_kind = 'quotation' then coalesce((p->>'valid_until')::date, current_date + v_quote_days) end,
      v_idem, coalesce(p->>'channel', 'counter'))
    returning id, code into v_id, v_code;
  exception when unique_violation then
    if v_idem is not null then
      select id, code into v_id, v_code
        from sales where org_id = v_org and idempotency_key = v_idem limit 1;
      if v_id is not null then
        return jsonb_build_object('id', v_id, 'code', v_code, 'idempotent', true);
      end if;
    end if;
    raise;
  end;

  for l in select * from jsonb_array_elements(p->'lines') loop
    n := n + 1;
    v_type := l->>'line_type';
    v_pid := null;
    v_det := null;
    v_opts := '{}';
    v_hsn := null;
    v_pmode := 'inclusive';
    v_qty := greatest(1, coalesce((l->>'qty')::int, 1));
    v_disc := coalesce((l->>'discount_pct')::numeric, 0);
    if v_disc < 0 or v_disc > 100 then raise exception 'Discount must be between 0 and 100'; end if;
    if v_disc > v_maxdisc and coalesce(v_role, '') not in ('owner', 'admin') then
      raise exception 'Discounts above % percent need an owner or admin', v_maxdisc;
    end if;

    if v_type = 'lens' then
      select * into v_pkg from lens_packages
        where id = (l->>'lens_package_id')::uuid and status = 'active' and org_id = v_org;
      if not found then raise exception 'Choose an active lens package'; end if;
      v_opts := array(select jsonb_array_elements_text(coalesce(l->'option_ids', '[]'::jsonb))::uuid);
      select coalesce(sum(price), 0), string_agg(name, ', ' order by display_order)
        into v_optsum, v_optnames
        from lens_options where id = any(v_opts) and status = 'active' and org_id = v_org;
      v_unit := v_pkg.base_price + v_optsum;
      v_tax := v_pkg.tax_pct;
      v_desc := v_pkg.name || ' lenses';
      v_det := v_optnames;
      v_hsn := '900150';
      v_pmode := 'inclusive';
      v_lab := true;
      if coalesce((l->>'requires_rx')::boolean, true) then v_rx_required := true; end if;

    elsif v_type in ('product', 'accessory') then
      v_pid := (l->>'product_id')::uuid;
      select p2.selling_price, p2.tax_pct, trim(coalesce(b.name, '') || ' ' || p2.model),
             p2.kind, coalesce(p2.hsn, ''), p2.price_mode
        into v_unit, v_tax, v_desc, v_pkind, v_hsn, v_pmode
        from products p2 left join brands b on b.id = p2.brand_id
       where p2.id = v_pid and p2.status = 'active' and p2.org_id = v_org;
      if v_unit is null then raise exception 'An item in the bag is no longer available'; end if;
      if v_pkind in ('frame', 'sunglass') then v_fdesc := v_desc; v_fpid := v_pid; end if;
      if v_kind = 'order' then
        select qty into v_have from stock where branch_id = v_branch and product_id = v_pid and org_id = v_org;
        v_have := coalesce(v_have, 0);
        if v_have < v_qty then raise exception 'Not enough stock for % (only % here)', v_desc, v_have; end if;
      end if;

    elsif v_type = 'service' then
      v_unit := (l->>'unit_price')::numeric;
      v_tax := coalesce((l->>'tax_pct')::numeric, 18);
      v_desc := nullif(trim(l->>'description'), '');
      if v_desc is null or v_unit is null or v_unit < 0 then
        raise exception 'Service items need a name and a price';
      end if;
      v_hsn := '999999';
      v_pmode := 'exclusive';
    else
      raise exception 'Unknown item type: %', v_type;
    end if;

    if not v_gst then v_tax := 0; end if;

    if v_pmode = 'exclusive' then
      v_taxable := round(v_qty * v_unit * (1 - v_disc / 100), 2);
      v_tax_amt := round(v_taxable * v_tax / 100, 2);
      v_tot := v_taxable + v_tax_amt;
      v_sub := v_sub + round(v_qty * v_unit * (1 + v_tax / 100), 2);
    else
      v_tot := round(v_qty * v_unit * (1 - v_disc / 100), 2);
      v_taxable := case when v_tax > 0 then round(v_tot / (1 + v_tax / 100), 2) else v_tot end;
      v_tax_amt := v_tot - v_taxable;
      v_sub := v_sub + v_qty * v_unit;
    end if;

    if v_gst and v_supply_type = 'intrastate' then
      v_cgst_p := v_tax / 2; v_sgst_p := v_tax / 2; v_igst_p := 0;
      v_cgst_a := round(v_tax_amt / 2, 2); v_sgst_a := v_tax_amt - round(v_tax_amt / 2, 2); v_igst_a := 0;
    elsif v_gst then
      v_cgst_p := 0; v_sgst_p := 0; v_igst_p := v_tax;
      v_cgst_a := 0; v_sgst_a := 0; v_igst_a := v_tax_amt;
    else
      v_cgst_p := 0; v_sgst_p := 0; v_igst_p := 0;
      v_cgst_a := 0; v_sgst_a := 0; v_igst_a := 0;
    end if;

    v_grand := v_grand + v_tot;
    v_taxable_tot := v_taxable_tot + v_taxable;
    v_cgst_tot := v_cgst_tot + v_cgst_a;
    v_sgst_tot := v_sgst_tot + v_sgst_a;
    v_igst_tot := v_igst_tot + v_igst_a;

    insert into sale_lines (org_id, sale_id, line_no, line_type, product_id, lens_package_id, option_ids,
      description, details, qty, unit_price, discount_pct, tax_pct, line_total,
      hsn, price_mode, taxable_value, cgst_pct, cgst_amt, sgst_pct, sgst_amt, igst_pct, igst_amt)
    values (v_org, v_id, n, v_type, v_pid,
      case when v_type = 'lens' then v_pkg.id end, v_opts,
      v_desc, v_det, v_qty, v_unit, v_disc, v_tax, v_tot,
      v_hsn, v_pmode, v_taxable, v_cgst_p, v_cgst_a, v_sgst_p, v_sgst_a, v_igst_p, v_igst_a)
    returning id into v_lid;

    if v_kind = 'order' and v_pid is not null then
      insert into stock_movements (org_id, branch_id, product_id, delta, reason, note)
      values (v_org, v_branch, v_pid, -v_qty, 'sale', v_code);
    end if;

    if v_kind = 'order' and v_type = 'lens' then
      insert into lab_orders (org_id, branch_id, sale_id, sale_line_id, customer_id,
        lens_package_id, lens_desc, lens_details, frame_desc, frame_product_id,
        rx_code, od_sph, od_cyl, od_axis, od_add, os_sph, os_cyl, os_axis, os_add,
        pd_far, pd_near, due_date)
      values (v_org, v_branch, v_id, v_lid, v_cust, v_pkg.id, v_desc, v_det, v_fdesc, v_fpid,
        v_rx->>'rx_code',
        (v_rx->>'od_sph')::numeric, (v_rx->>'od_cyl')::numeric,
        (v_rx->>'od_axis')::int,    (v_rx->>'od_add')::numeric,
        (v_rx->>'os_sph')::numeric, (v_rx->>'os_cyl')::numeric,
        (v_rx->>'os_axis')::int,    (v_rx->>'os_add')::numeric,
        (v_rx->>'pd_far')::numeric, (v_rx->>'pd_near')::numeric,
        current_date + v_lead);
    end if;
  end loop;

  if v_kind = 'order' and v_rx_required and v_rx is null then
    raise exception 'Lens orders need a prescription. Add one first.';
  end if;

  update sales set
    subtotal       = v_sub,
    discount_total = greatest(0, round(v_sub - v_grand, 2)),
    tax_included   = v_cgst_tot + v_sgst_tot + v_igst_tot,
    grand_total    = v_grand,
    taxable_total  = v_taxable_tot,
    cgst_total     = v_cgst_tot,
    sgst_total     = v_sgst_tot,
    igst_total     = v_igst_tot,
    needs_lab      = v_lab,
    status         = case when v_kind = 'quotation' then 'draft' when v_lab then 'lab_pending' else 'ready' end
  where id = v_id;

  -- Coupon redemption is now recorded once, under the sale's idempotency key.
  if v_coupon_id is not null then
    select * into v_coupon from coupons
      where id = v_coupon_id and org_id = v_org and is_active;
    if found then
      if v_coupon.max_uses is not null and v_coupon.uses >= v_coupon.max_uses then
        raise exception 'This coupon has reached its usage limit';
      end if;
      if v_coupon.per_customer > 0 and exists (
        select 1 from coupon_uses where coupon_id = v_coupon.id and customer_id = v_cust
      ) then raise exception 'This customer has already used this coupon'; end if;
      v_coupon_discount := coalesce(nullif(p->>'discount', '')::numeric, greatest(0, round(v_sub - v_grand, 2)));
      insert into coupon_uses (coupon_id, customer_id, sale_id, discount)
        values (v_coupon.id, v_cust, v_id, v_coupon_discount);
      update coupons set uses = uses + 1 where id = v_coupon.id;
    end if;
  end if;

  if v_qid is not null then update sales set status = 'converted' where id = v_qid; end if;
  if v_kind = 'order' and v_pay > 0 then
    insert into payments (org_id, sale_id, amount, method, reference)
    values (v_org, v_id, v_pay, coalesce(p->'payment'->>'method', 'cash'),
      nullif(p->'payment'->>'reference', ''));
  end if;

  return jsonb_build_object('id', v_id, 'code', v_code);
end $function$;


-- Staff in the same org must be able to read payment receipts. The old
-- policy only allowed the customer whose auth id matched customer.auth_user_id.
drop policy if exists online_payments_staff_select on public.online_payments;
create policy online_payments_staff_select on public.online_payments
  for select to authenticated
  using (org_id = current_org());

-- Website-order status changes must not depend on an online payment existing:
-- COD website orders have one, but no online_payments row.
CREATE OR REPLACE FUNCTION public.advance_web_order(p_sale uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s sales; rank constant text[] := array['lab_pending', 'in_workshop', 'qc', 'ready', 'delivered'];
begin
  if not public.has_perm('web_orders') then raise exception 'You are not allowed to manage website orders' using errcode = '42501'; end if;
  if p_status <> all (rank[2:5]) then raise exception 'Invalid status'; end if;
  select * into s from sales where id = p_sale and org_id = public.current_org() and kind = 'order' for update;
  if not found or s.channel is distinct from 'storefront' then raise exception 'Website order not found'; end if;
  if not public.can_access_branch(s.branch_id) then raise exception 'Not authorised for this branch' using errcode = '42501'; end if;
  if array_position(rank, s.status) is null or array_position(rank, p_status) <= array_position(rank, s.status) then raise exception 'Order cannot move to that status' ; end if;
  update sales set status = p_status, updated_at = now() where id = s.id;
end $function$;

-- >>> 20261128110000_offline_sync_queue.sql
-- The Offline Sync screen used to claim "All data is synced" from a hardcoded
-- paragraph. Give it a real, org-scoped queue to read so its state always
-- comes from the database. Offline clients record a row here when they accept
-- a transaction while disconnected; the screen shows anything not yet synced.

create table if not exists public.offline_transactions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  entity      text not null,
  entity_id   uuid,
  payload     jsonb not null default '{}'::jsonb,
  status      text not null default 'pending' check (status in ('pending', 'syncing', 'synced', 'failed')),
  attempts    integer not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  synced_at   timestamptz
);

create index if not exists offline_transactions_pending_idx
  on public.offline_transactions (org_id, status, created_at);

alter table public.offline_transactions enable row level security;

drop policy if exists offline_transactions_org_rw on public.offline_transactions;
create policy offline_transactions_org_rw on public.offline_transactions
  for all to authenticated
  using (org_id = public.current_org())
  with check (org_id = public.current_org());

grant select, insert, update on public.offline_transactions to authenticated;
