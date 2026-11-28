-- PowerOS module 09_fixes_hardening: Customer phone uniqueness, cross-tenant and security fixes, role model, break-glass, grandfather backfill, schema drift, recovered features, audit fixes
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 20261207000000_customer_phone_uniqueness.sql, 20261208000000_patient_customer_id_columns.sql, 20261209000000_cross_tenant_policy_fixes.sql, 20261210000000_branch_scoped_money_reads.sql, 20261211000000_subscription_usage_refresh.sql, 20261212000000_role_model_expansion.sql, 20261213000000_cancelled_access_until_period_end.sql, 20261214000000_platform_break_glass.sql, 20261215000000_grandfather_backfill_function.sql, 20261216000000_security_audit_fixes.sql, 20261217000000_fix_schema_drift.sql, 20261217000010_critical_integrity_fixes.sql, 20261217000020_place_sale_restore.sql, 20261217000030_roles_audit_consent.sql, 20261218000000_recover_out_of_band_features.sql, 20261219000000_site_pages_defaults.sql, 20261127010000_guide_accessories.sql, 20261220000000_audit_fixes.sql

-- >>> 20261207000000_customer_phone_uniqueness.sql
-- Website-portal signups often arrive with no phone number, and sync_auth_to_customer()
-- stores the empty string (customers.phone is NOT NULL, so it cannot store NULL).
-- Migration 0042 made (org_id, phone) unique for every non-null value, which meant the
-- SECOND phone-less signup in an organisation failed with a duplicate-key error — the
-- auth insert itself was rejected. Keep the duplicate guard where it matters (real
-- phone numbers) and ignore the "unknown" placeholder value.
drop index if exists public.customers_phone_unique;
create unique index if not exists customers_phone_unique
  on public.customers (org_id, phone)
  where phone is not null and phone <> '';

-- >>> 20261208000000_patient_customer_id_columns.sql
-- The back-fill trigger from 20261125010000 writes sales.patient_customer_id and
-- lab_orders.patient_customer_id, but no migration in this repo ever creates those
-- columns: on a fresh database the BEFORE INSERT trigger therefore raises
--   record "new" has no field "patient_customer_id"
-- and every POS sale, website order and lab order is rejected. (In the environment
-- that migration was written against, the columns already existed.)
--
-- Create them when missing, copy the value the trigger would have derived, then hold
-- the NOT NULL invariant the original schema had. customer_id is NOT NULL on both
-- tables, so the back-fill always succeeds.
alter table public.sales
  add column if not exists patient_customer_id uuid references public.customers(id) on delete set null;
alter table public.lab_orders
  add column if not exists patient_customer_id uuid references public.customers(id) on delete set null;

update public.sales
   set patient_customer_id = customer_id
 where patient_customer_id is null and patient_customer_id is distinct from customer_id;
update public.lab_orders
   set patient_customer_id = customer_id
 where patient_customer_id is null and patient_customer_id is distinct from customer_id;

alter table public.sales alter column patient_customer_id set not null;
alter table public.lab_orders alter column patient_customer_id set not null;

-- >>> 20261209000000_cross_tenant_policy_fixes.sql
-- Cross-tenant read fixes (acceptance: "org A cannot read/write org B data").
--
-- 1. branches_active_read was created by 0020 for authenticated users with the
--    qualifier `is_active` and no organisation filter, so every signed-in user in
--    every tenant could read every other tenant's active branches. Staff already
--    have the org-scoped branch_read policy; this one now adds the same boundary
--    while keeping 0020's "active branches only" intent.
--    (20261122010000's automatic org-patching loop skipped it because it only
--    rewrites policies whose roles include anon/public.)
drop policy if exists branches_active_read on public.branches;
create policy branches_active_read on public.branches
  for select to authenticated
  using (is_active and org_id = public.current_org());

-- 2. site_pages.sp_anon was created after that same patch loop ran, so the public
--    website could render any tenant's pages. request_org() resolves the storefront
--    host for visitors and falls back to the signed-in user's own organisation.
drop policy if exists sp_anon on public.site_pages;
create policy sp_anon on public.site_pages
  for select to anon, authenticated
  using (is_active and org_id = public.request_org());

-- >>> 20261210000000_branch_scoped_money_reads.sql
-- Branch-private money data must stay branch-scoped (see 20261126000000:
-- "cashbook, expenses, day closing, purchases, credit notes, stock movements
-- stays branch-scoped"). The generic perm_read policies added by 20261122010000
-- only checked the organisation, so a branch manager with the finance permission
-- could read every branch's money data in the company — RLS ORs the permissive
-- policies, which made the branch-scoped *_rls_sel policies pointless.
--
-- Keep the original shape (org match + permission) and add the branch boundary for
-- signed-in users. Owners and admins pass can_access_branch() for every branch in
-- their organisation; the null-org path (public storefront context) is unchanged.
drop policy if exists perm_read on public.cashbook;
create policy perm_read on public.cashbook as permissive for select
  using ((current_org() is null or (has_permission('finance.view') and can_access_branch(branch_id)))
         and org_id = public.request_org());

drop policy if exists perm_read on public.day_closings;
create policy perm_read on public.day_closings as permissive for select
  using ((current_org() is null or (has_permission('finance.view') and can_access_branch(branch_id)))
         and org_id = public.request_org());

drop policy if exists perm_read on public.expenses;
create policy perm_read on public.expenses as permissive for select
  using ((current_org() is null or (has_permission('expenses.manage') and can_access_branch(branch_id)))
         and org_id = public.request_org());

drop policy if exists perm_read on public.purchase_invoices;
create policy perm_read on public.purchase_invoices as permissive for select
  using ((current_org() is null or (has_permission('purchases.manage') and can_access_branch(branch_id)))
         and org_id = public.request_org());

-- >>> 20261211000000_subscription_usage_refresh.sql
-- Usage snapshots (plan §7 limit keys, §6 /subscription/usage).
--
-- org_usage() computes live counts on demand; subscription_usage keeps a
-- per-period history so the company usage page and the platform admin view can
-- show "this month so far" instead of a number that silently changes.
-- The unique key (org_id, metric, period_start) makes refresh idempotent.

create or replace function public.refresh_subscription_usage(p_org uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period timestamptz := date_trunc('month', now());
  v_rows integer := 0;
  r record;
begin
  -- Callers may only refresh their own organisation. Service-role callers
  -- (cron, platform admin client) have no auth.uid() and pass this guard.
  if auth.uid() is not null
     and not exists (select 1 from public.profiles pr where pr.id = auth.uid() and pr.org_id = p_org)
     and not exists (select 1 from public.platform_users pu where pu.user_id = auth.uid() and pu.is_active) then
    raise exception 'refresh_subscription_usage: organisation mismatch';
  end if;

  for r in select metric, value from public.org_usage(p_org) loop
    insert into public.subscription_usage (org_id, metric, value, period_start, period_end, updated_at)
    values (p_org, r.metric, r.value, v_period, v_period + interval '1 month', now())
    on conflict (org_id, metric, period_start)
    do update set value = excluded.value, updated_at = now();
    v_rows := v_rows + 1;
  end loop;
  return v_rows;
end $$;

-- Scheduler variant: one pass over every organisation. Service-role only —
-- tenants must not be able to trigger company-wide work from a session.
create or replace function public.refresh_subscription_usage()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total integer := 0;
  o record;
begin
  -- The scheduler carries no tenant identity. Clear any residual JWT claims
  -- (set_config(..., true) is transaction-scoped, so a session can outlive the
  -- reset role that follows it) so the per-org guard sees a cron/service caller
  -- instead of a stale authenticated member of some other company.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  for o in select id from public.organizations loop
    v_total := v_total + public.refresh_subscription_usage(o.id);
  end loop;
  return v_total;
end $$;

revoke execute on function public.refresh_subscription_usage() from public, anon, authenticated;
grant execute on function public.refresh_subscription_usage() to service_role;
-- The per-org variant is self-guarding (own org or platform admin only).
revoke execute on function public.refresh_subscription_usage(uuid) from public, anon;
grant execute on function public.refresh_subscription_usage(uuid) to authenticated, service_role;

-- Daily snapshot, installed only when pg_cron is present (same note as
-- 20261206000000_subscription_lifecycle.sql). The `/subscription/usage` page
-- refreshes the caller's own row on demand, so local/dev without pg_cron still
-- shows fresh numbers.
do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'subscription-usage') then
      perform cron.unschedule('subscription-usage');
    end if;
    perform cron.schedule('subscription-usage', '5 0 * * *',
                          $$select public.refresh_subscription_usage()$$);
  end if;
end $do$;

-- >>> 20261212000000_role_model_expansion.sql
-- Role model expansion (plan §5: "role-based employee workspaces").
-- The app already ships ten employee roles (validators, /settings/roles, the
-- per-role widgets on /) but the database still enforced the original four
-- keys, so an owner assigning "accountant" would fail a CHECK and (worse) the
-- middleware route rules would bounce any non-standard key into a redirect
-- loop. This widens the allow-lists additively: every existing key stays
-- valid and owner/admin/branch_manager/staff behaviour is unchanged.
--
-- Specialised roles are staff-tier for routing (branch-bound, no admin
-- routes); what distinguishes them is their default permission grants below.

-- ── 1. profiles may carry any app role key ───────────────────────────────────
alter table profiles drop constraint if exists profiles_role_key_chk;
alter table profiles add constraint profiles_role_key_chk check (role_key in (
  'owner', 'admin', 'branch_manager', 'staff',
  'optometrist', 'sales_executive', 'cashier',
  'inventory_manager', 'lab_technician', 'accountant', 'receptionist'));

-- ── 2. Per-org grants exist for every non-admin role ─────────────────────────
-- owner/admin bypass has_perm() outright, so they never need rows here.
alter table role_permissions drop constraint if exists role_permissions_role_key_check;
alter table role_permissions add constraint role_permissions_role_key_check check (role_key in (
  'branch_manager', 'staff',
  'optometrist', 'sales_executive', 'cashier',
  'inventory_manager', 'lab_technician', 'accountant', 'receptionist'));

-- ── 3. Invitations can carry any non-admin role ──────────────────────────────
alter table staff_invitations drop constraint if exists staff_invitations_role_key_check;
alter table staff_invitations add constraint staff_invitations_role_key_check check (role_key in (
  'admin', 'branch_manager', 'staff',
  'optometrist', 'sales_executive', 'cashier',
  'inventory_manager', 'lab_technician', 'accountant', 'receptionist'));

-- ── 4. Default grants per specialised role ───────────────────────────────────
-- permission_catalog drives seed_org_permissions() for new organisations.
-- crm_manage and discount_override stay branch_manager-only on purpose:
-- CRM routes are manager-tier and discount override is a sensitive right.
update permission_catalog set default_roles = array['branch_manager', 'accountant', 'cashier']
  where key = 'finance_view';
update permission_catalog set default_roles = array['branch_manager', 'accountant']
  where key in ('expenses', 'day_closing', 'reports_view');
update permission_catalog set default_roles = array['branch_manager', 'inventory_manager']
  where key in ('catalogue_edit', 'stock_adjust', 'stock_audit', 'transfers_approve', 'purchases_manage');
update permission_catalog set default_roles = array['branch_manager', 'sales_executive']
  where key = 'web_orders';
update permission_catalog set default_roles = array['branch_manager', 'cashier']
  where key = 'credit_notes.issue';

-- ── 5. Seeding accepts the new keys, then backfills existing organisations ──
create or replace function public.seed_org_permissions(p_org uuid) returns void
language sql security definer set search_path to 'public' as $function$
  insert into role_permissions (org_id, role_key, permission)
  select p_org, r, c.key from permission_catalog c, unnest(c.default_roles) r
  where r in ('branch_manager', 'staff',
              'optometrist', 'sales_executive', 'cashier',
              'inventory_manager', 'lab_technician', 'accountant', 'receptionist')
  on conflict do nothing $function$;
select public.seed_org_permissions(id) from organizations;

-- ── 6. Owners/admins may grant any non-admin role ────────────────────────────
create or replace function public.set_role_permission(p_role text, p_permission text, p_allowed boolean)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not public.is_admin() then raise exception 'Only owners and admins can change permissions' using errcode='42501'; end if;
  if p_role not in ('branch_manager', 'staff',
                    'optometrist', 'sales_executive', 'cashier',
                    'inventory_manager', 'lab_technician', 'accountant', 'receptionist')
     or p_allowed is null or not exists(select 1 from public.permission_catalog where key=p_permission) then
    raise exception 'Invalid role permission';
  end if;
  insert into public.role_permissions(org_id, role_key, permission, allowed)
  values(public.current_org(), p_role, p_permission, p_allowed)
  on conflict(org_id, role_key, permission) do update
    set allowed = excluded.allowed, updated_by = auth.uid(), updated_at = now();
end $function$;

-- ── 7. Staff lifecycle RPCs accept the full role set ─────────────────────────
create or replace function public.admin_update_staff(p_id uuid, p_role text default null, p_branch uuid default null,
    p_set_branch boolean default false, p_deactivated boolean default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c profiles; t profiles; v_role text; v_deact boolean;
begin
  select * into c from profiles where id = auth.uid() and is_approved and not deactivated;
  if not found or c.role_key not in ('owner', 'admin') then raise exception 'Only owners and admins can manage staff' using errcode = '42501'; end if;
  select * into t from profiles where id = p_id and org_id = c.org_id for update;
  if not found then raise exception 'Staff member not found'; end if;
  if t.id = c.id and (p_role is not null or p_deactivated is true) then raise exception 'You cannot change your own role or deactivate yourself'; end if;
  if c.role_key <> 'owner' and (t.role_key in ('owner', 'admin') or p_role in ('owner', 'admin')) then
    raise exception 'Only an owner can manage or grant admin/owner access' using errcode = '42501'; end if;
  if p_role is not null and p_role not in ('owner', 'admin', 'branch_manager', 'staff',
      'optometrist', 'sales_executive', 'cashier',
      'inventory_manager', 'lab_technician', 'accountant', 'receptionist') then
    raise exception 'Invalid role'; end if;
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

create or replace function public.invite_staff(p_email text, p_role text, p_branch uuid default null) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare c profiles; v_id uuid; v_email text := lower(trim(p_email));
begin
  select * into c from profiles where id = auth.uid() and is_approved and not deactivated;
  if not found or c.role_key not in ('owner', 'admin') then raise exception 'Only owners and admins can invite staff' using errcode = '42501'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if p_role not in ('admin', 'branch_manager', 'staff',
                    'optometrist', 'sales_executive', 'cashier',
                    'inventory_manager', 'lab_technician', 'accountant', 'receptionist') then
    raise exception 'Invalid role'; end if;
  if c.role_key <> 'owner' and p_role = 'admin' then raise exception 'Only an owner can invite admins' using errcode = '42501'; end if;
  -- Every non-admin role is branch-bound: the invite must say where they work.
  if p_role not in ('owner', 'admin') and p_branch is null then raise exception 'Choose a branch'; end if;
  if p_branch is not null and not exists (select 1 from branches where id = p_branch and org_id = c.org_id and is_active) then raise exception 'Branch not in your organisation'; end if;
  update staff_invitations set revoked_at = now() where org_id = c.org_id and lower(email) = v_email and accepted_at is null and revoked_at is null;
  insert into staff_invitations (org_id, email, role_key, branch_id) values (c.org_id, v_email, p_role, p_branch) returning id into v_id;
  return v_id;
end $$;

-- >>> 20261213000000_cancelled_access_until_period_end.sql
-- Cancelled is not a lockout (plan §8 + lifecycle step 4).
--
-- The plan's state table spells out write blocking for 'expired' and
-- 'suspended' but not for 'cancelled', and the lifecycle job has always
-- treated cancelled as a state that runs until current_period_end ("Cancelled
-- at the end of the period it already paid for") before flipping the row to
-- 'expired'. The entitlement function disagreed: it blocked writes the moment
-- a company cancelled, which locked staff out mid-day and made the later
-- cancelled -> expired transition pointless bookkeeping.
--
-- New rule, in one place (resolve_entitlements is the single source both the
-- app gate and any future DB consumer read):
--   expired / suspended      -> writes blocked from the moment they are set
--   cancelled, period still running -> writes allowed (auto_renew is off)
--   cancelled, period over (or no period) -> writes blocked until renewal
-- Reads, billing, export and support stay open for all of them either way.

create or replace function public.resolve_entitlements(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare
  v_sub record;
  v_plan record;
  v_status text;
  v_features jsonb := '{}'::jsonb;
  v_limits jsonb := '{}'::jsonb;
begin
  select * into v_sub from public.org_subscriptions
    where org_id = p_org order by created_at desc limit 1;

  if v_sub is null then
    -- No subscription: minimal read-only entitlements
    return jsonb_build_object('status','none','features',jsonb_build_object(),'limits',jsonb_build_object('branches',1,'employees',3,'customers',100,'storage_mb',100));
  end if;

  v_status := v_sub.status;
  -- grace window handling
  if v_status = 'past_due' and v_sub.grace_ends_at is not null and v_sub.grace_ends_at > now() then
    v_status := 'grace';
  end if;

  select * into v_plan from public.billing_plans where id = v_sub.plan_id;

  if v_plan is null then
    return jsonb_build_object('status', v_status, 'features', jsonb_build_object(), 'limits', jsonb_build_object());
  end if;

  v_features := coalesce(v_plan.features, '{}'::jsonb);
  v_limits := jsonb_build_object(
    'branches', v_plan.max_branches,
    'employees', v_plan.max_employees,
    'customers', v_plan.max_customers,
    'storage_mb', v_plan.storage_mb
  );

  -- Expired/suspended block writes immediately. Cancelled only blocks once the
  -- period it already paid for has ended (the daily lifecycle job then moves
  -- the row to 'expired', so the blocked state never dangles on 'cancelled').
  if v_status in ('expired','suspended')
     or (v_status = 'cancelled'
         and (v_sub.current_period_end is null or v_sub.current_period_end <= now())) then
    v_features := v_features || jsonb_build_object('_writes_blocked', true);
  end if;

  return jsonb_build_object(
    'status', v_status,
    'plan_code', v_plan.code,
    'plan_name', v_plan.name,
    'trial_ends_at', v_sub.trial_ends_at,
    'grace_ends_at', v_sub.grace_ends_at,
    'current_period_end', v_sub.current_period_end,
    'features', v_features,
    'limits', v_limits
  );
end $$;

grant execute on function public.resolve_entitlements(uuid) to authenticated, service_role;

-- >>> 20261214000000_platform_break_glass.sql
-- Platform break-glass (plan §6/§10 + acceptance criterion 5).
--
-- Platform admins run companies through billing/subscription metadata only;
-- customer records are company-private. When support genuinely needs to look at
-- a company's private data, access must be EXPLICIT (a typed reason of at least
-- 10 characters), SCOPED (one platform user × one company), SHORT-LIVED
-- (30 minutes, bounded by the database itself) and AUDITED (platform_audit_logs
-- on grant, view and revoke — the app writes those alongside this row).
--
-- This table is the grant. RLS is enabled with NO policies and privileges are
-- revoked from anon/authenticated, so tenants can neither read nor mint grants:
-- only the service-role client reaches it, and only from platform routes after
-- requirePlatform() has succeeded.

create table if not exists public.break_glass_grants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  platform_user_id uuid not null,              -- auth user id of the platform admin
  reason text not null check (length(trim(reason)) >= 10),
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  viewed_at timestamptz,
  revoked_at timestamptz,
  constraint break_glass_window check (expires_at > granted_at)
);

create index if not exists break_glass_grants_org_idx
  on public.break_glass_grants (org_id, granted_at desc);

alter table public.break_glass_grants enable row level security;
-- Deliberately zero policies: deny-by-default for every tenant role.
revoke all on table public.break_glass_grants from anon, authenticated;

-- >>> 20261215000000_grandfather_backfill_function.sql
-- Grandfathering backfill as a first-class, testable function
-- (plan §11 criterion 9: "migrations apply cleanly to an existing DB;
-- backfill grandfathered plans").
--
-- 20261201000000 step 9 ran this exact statement inline during the original
-- rollout. Extracting it here makes it re-runnable (idempotent — only
-- organisations with NO subscription row at all are touched) so a restored or
-- imported database can reach the same invariant, and supabase/tests/
-- saas_platform.sql can assert the behaviour for real instead of trusting the
-- statement exists.
--
-- Scope: an organisation with no subscription row resolves to status 'none'
-- (writes blocked, reads only). Grandfathering it onto the hidden, free
-- 'legacy' plan is exactly what the plan promises for pre-subscription data.
-- Any organisation that already has a subscription row — trialing, expired,
-- cancelled, whatever — is never touched; its own history is preserved.
--
-- EXECUTE is revoked from tenant roles: only the migration superuser and the
-- service role can run it (org_subscriptions writes are service-side anyway).

create or replace function public.backfill_grandfather_subscriptions()
returns integer language sql security definer set search_path = public as $$
  with inserted as (
    insert into public.org_subscriptions (org_id, plan_id, status, current_period_start, current_period_end)
    select o.id, (select id from public.billing_plans where code = 'legacy'), 'active',
           now(), now() + interval '10 years'
    from public.organizations o
    where not exists (select 1 from public.org_subscriptions s where s.org_id = o.id)
    returning 1
  )
  select count(*) from inserted;
$$;

revoke execute on function public.backfill_grandfather_subscriptions() from public, anon, authenticated;
grant execute on function public.backfill_grandfather_subscriptions() to service_role;

-- Re-apply the invariant on every migration run (no-op on a healthy database).
select public.backfill_grandfather_subscriptions();

-- >>> 20261216000000_security_audit_fixes.sql
-- Phase 7 — RLS policy audit: findings and fixes (plan §4 bullet 5, §10 risk 1).
-- Audit method + manual checklist: docs/SECURITY_PENTEST_CHECKLIST.md.
-- Regression proof: supabase/tests/rls_audit.sql.
--
-- Finding 1 — views bypassed RLS.
-- customer_orders, customer_loyalty_balance, itc_summary, open_po_value and
-- product_review_summary were created without security_invoker, so they ran
-- with the owner's (postgres) rights and ignored the RLS of their base
-- tables. Any authenticated tenant could read every organisation's rows
-- straight from the PostgREST endpoint. Fix: run them with the caller's
-- rights; the underlying tenant policies then scope each caller to its own
-- organisation. The service role (BYPASSRLS) still sees every row, and the
-- two public_* views are deliberately untouched — they filter on
-- request_org() by design and only expose website-public rows.
alter view public.customer_orders set (security_invoker = true);
alter view public.customer_loyalty_balance set (security_invoker = true);
alter view public.itc_summary set (security_invoker = true);
alter view public.open_po_value set (security_invoker = true);
alter view public.product_review_summary set (security_invoker = true);

-- Finding 2 — cross-org RPCs.
-- resolve_entitlements(org), org_usage(org) and seed_org_permissions(org)
-- were executable by any authenticated user (and, through the default PUBLIC
-- grant, by anon) with an arbitrary org argument: a cross-org read of
-- subscription state and headcounts, plus a cross-org permission re-seed.
-- The app only ever needs "my own organisation", so the parameter is taken
-- away entirely for tenant roles:
--   * revoke the raw functions from tenant roles (service_role, triggers,
--     definer functions and migrations keep EXECUTE — all non-tenant
--     callers),
--   * expose no-arg wrappers that resolve the caller's org server-side via
--     current_org() (profiles lookup by verified auth.uid(), so a tenant can
--     only ever resolve itself).
revoke execute on function public.resolve_entitlements(uuid) from public, anon, authenticated;
revoke execute on function public.org_usage(uuid) from public, anon, authenticated;
revoke execute on function public.seed_org_permissions(uuid) from public, anon, authenticated;
grant execute on function public.resolve_entitlements(uuid) to service_role;
grant execute on function public.org_usage(uuid) to service_role;
grant execute on function public.seed_org_permissions(uuid) to service_role;

create or replace function public.my_entitlements()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.current_org() is null then null
              else public.resolve_entitlements(public.current_org()) end;
$$;
grant execute on function public.my_entitlements() to authenticated;

create or replace function public.my_org_usage()
returns table(metric text, value bigint)
language sql stable security definer set search_path = public as $$
  select u.* from public.org_usage(public.current_org()) u;
$$;
grant execute on function public.my_org_usage() to authenticated;

-- Finding 3 — unscoped review insert.
-- product_reviews.reviews_insert had WITH CHECK (true) while every read
-- policy on the same table scopes with request_org(): an anon caller could
-- insert review rows (pending, but still writes) into any organisation if it
-- knew a product id — and product ids are public via public_catalog. Tighten
-- the insert to the same resolution the read policies use.
drop policy if exists reviews_insert on product_reviews;
create policy reviews_insert on product_reviews
  for insert to anon with check (org_id = request_org());

-- >>> 20261217000000_fix_schema_drift.sql
-- Forward security fixes for tenant-facing public policies.
-- This migration is intentionally separate from older migrations that may
-- already be marked applied in hosted Supabase projects.

-- Site pages are public only within the storefront tenant resolved from host.
drop policy if exists sp_anon on public.site_pages;
create policy sp_anon on public.site_pages
  for select to anon, authenticated
  using (is_active and org_id = public.request_org());

-- A public review must belong to the current storefront and an active product
-- in that same organisation. Do not trust a browser-supplied customer_id or
-- verified_purchase flag; verified purchase attribution requires a separate
-- server-side order check and is deliberately disabled until then.
drop policy if exists reviews_insert on public.product_reviews;
create policy reviews_insert on public.product_reviews
  for insert to anon, authenticated
  with check (
    org_id = public.request_org()
    and customer_id is null
    and verified_purchase = false
    and status = 'pending'
    and exists (
      select 1
      from public.products p
      where p.id = product_id
        and p.org_id = public.request_org()
        and p.status = 'active'
        and p.visible_on_website = true
    )
  );

-- Tenant IDs and names are not a public directory. Storefront code resolves
-- the active organisation through the host-bound org_for_host RPC instead.
drop policy if exists org_anon on public.organizations;

-- >>> 20261217000010_critical_integrity_fixes.sql
-- 20261217000010: Critical integrity fixes found by the advanced pilot audit (Nov 2026).
--
-- Applied migrations are never edited in place; each fix here supersedes an
-- older definition or adds a missing constraint. Safe to re-run.

-- ── 1. Deactivated staff must lose all organisation access (RBAC-005) ────────
-- current_org() is the gate behind every RLS policy and every RPC. It checked
-- is_approved only, so flipping profiles.deactivated = true left the account
-- fully authorised until the session was deleted. Include the flag here so
-- revocation takes effect on the next request, not never.
create or replace function public.current_org() returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from profiles
   where id = auth.uid()
     and is_approved
     and coalesce(deactivated, false) = false
$$;

-- ── 2. Two staff registering the same mobile (CRM-010) ──────────────────────
-- The app checks for duplicates before inserting, but two requests can both
-- pass that check. A transaction-scoped advisory lock keyed by
-- (org, digits-only phone) serialises those writers; the second one sees the
-- first row and gets a readable error instead of creating a second customer.
-- Use a trigger rather than a unique index so this migration applies even to
-- databases that already contain the legacy duplicate pair. Once those rows
-- are merged, the plain unique index below can be enabled as well.
create or replace function public.customers_unique_phone() returns trigger
language plpgsql set search_path = public as $$
declare
  v_dup text;
  v_phone text := regexp_replace(coalesce(new.phone, ''), '\D', '', 'g');
begin
  if v_phone = '' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.org_id::text || ':' || v_phone, 0));
  select customer_code into v_dup
    from customers
   where org_id = new.org_id
     and regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_phone
     and id <> new.id
   limit 1;
  if found then
    raise exception 'A customer already exists (%) with this mobile number. Open that record instead of creating a duplicate.', v_dup;
  end if;
  return new;
end $$;
drop trigger if exists trg_customers_unique_phone on customers;
create trigger trg_customers_unique_phone
  before insert or update of phone, org_id on customers
  for each row execute function public.customers_unique_phone();

-- Optional backstop for clean databases. If this migration fails here, merge
-- the reported duplicates first (see pilot report), then re-run just this line.
-- create unique index if not exists customers_org_phone_uq
--   on customers (org_id, regexp_replace(phone, '\D', '', 'g'))
--   where phone is not null and phone <> '';

-- ── 3. Barcode reused on two products (INV-008) ─────────────────────────────
-- Sale lines snapshot product details, but scanning resolves the barcode to a
-- single product. A shared barcode silently bills the wrong SKU; reject it.
-- Current data has no duplicate non-empty barcodes, so this applies cleanly.
create unique index if not exists products_org_barcode_uq
  on products (org_id, barcode)
  where barcode is not null and btrim(barcode) <> '';

-- ── 4. Expired / unapproved prescriptions cannot open a new order (RX-018) ──
-- The order already snapshots the prescription (rx_snapshot), so editing the
-- original never rewrites a placed order. The missing piece was a check at
-- order creation: an expired Rx could still be sold and only showed a coloured
-- pill in the list. Quotations are exempt; an order is the clinical hand-off.
create or replace function public.sales_rx_valid() returns trigger
language plpgsql set search_path = public as $$
declare
  v_status text;
  v_valid date;
  v_review text;
begin
  if new.prescription_id is null or new.kind <> 'order' then return new; end if;
  select status, valid_till, to_jsonb(p)->>'review_status' into v_status, v_valid, v_review
    from prescriptions p where p.id = new.prescription_id;
  if not found then
    raise exception 'That prescription no longer exists. Choose a current one.';
  end if;
  if coalesce(v_status, 'active') <> 'active' then
    raise exception 'That prescription is % and cannot be used for a new order.', v_status;
  end if;
  -- tolerate either schema: older databases have no review_status column.
  if v_review is not null and v_review not in ('approved', 'pending') then
    raise exception 'That prescription is % and needs optometrist approval before a new order.', v_review;
  end if;
  if v_valid is not null and v_valid < current_date then
    raise exception 'That prescription expired on %. Renew it before placing a new order.', v_valid;
  end if;
  return new;
end $$;
drop trigger if exists trg_sales_rx_valid on sales;
create trigger trg_sales_rx_valid
  before insert or update of prescription_id, kind on sales
  for each row execute function public.sales_rx_valid();

-- ── 5. Incomplete cylinder/axis combinations (RX-012) ───────────────────────
-- The UI warns, but the exam form writes prescriptions through a different
-- server action that only checked numeric ranges. Enforce the pair in the
-- database so no writer (OCR, portal, exam, import) can store half a pair.
create or replace function public.prescriptions_check_pairs() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(new.od_cyl, 0) <> 0 and new.od_axis is null then
    raise exception 'Right eye (OD): add an axis because a cylinder is set.';
  end if;
  if coalesce(new.os_cyl, 0) <> 0 and new.os_axis is null then
    raise exception 'Left eye (OS): add an axis because a cylinder is set.';
  end if;
  if coalesce(new.od_cyl, 0) = 0 and new.od_axis is not null
     and coalesce(new.od_sph, 0) = 0 and coalesce(new.od_add, 0) = 0 then
    raise exception 'Right eye (OD): an axis needs a cylinder.';
  end if;
  if coalesce(new.os_cyl, 0) = 0 and new.os_axis is not null
     and coalesce(new.os_sph, 0) = 0 and coalesce(new.os_add, 0) = 0 then
    raise exception 'Left eye (OS): an axis needs a cylinder.';
  end if;
  return new;
end $$;
drop trigger if exists trg_rx_pairs on prescriptions;
create trigger trg_rx_pairs before insert or update on prescriptions
  for each row execute function public.prescriptions_check_pairs();

-- ── 6. Visual acuity must reach the prescription (RX-006 / RX-020) ──────────
-- save_eye_examination writes the prescription before the examination, so a
-- column-list insert cannot see the VA captured on the exam. Copy the aided VA
-- (falling back to unaided) into the linked prescription in the same
-- transaction. Aided values already on the Rx are never overwritten by nulls.
create or replace function public.exam_va_to_prescription() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.prescription_id is null then return new; end if;
  update public.prescriptions p
     set od_va_dist = coalesce(new.va_od_dist_a, new.va_od_dist_ua, p.od_va_dist),
         os_va_dist = coalesce(new.va_os_dist_a, new.va_os_dist_ua, p.os_va_dist),
         od_va_near = coalesce(new.va_od_near_a, new.va_od_near_ua, p.od_va_near),
         os_va_near = coalesce(new.va_os_near_a, new.va_os_near_ua, p.os_va_near)
   where p.id = new.prescription_id
     and p.org_id = new.org_id;
  return new;
end $$;
drop trigger if exists trg_exam_va_to_rx on eye_examinations;
create trigger trg_exam_va_to_rx
  after insert or update of prescription_id, va_od_dist_a, va_os_dist_a, va_od_near_a, va_os_near_a
  on eye_examinations
  for each row execute function public.exam_va_to_prescription();

-- >>> 20261217000020_place_sale_restore.sql
-- 20261217000020: Restore the full place_sale and make idempotency real.
--
-- History: 0007 had GST snapshots + lab-order creation; 0030/0031 added
-- idempotency_key and a version that WROTE it; 0032 and 0037 replaced the
-- function with stubs; 0039 restored sales but omitted BOTH the key insert and
-- the GST/lab work. Result: replay after a lost response duplicated the sale
-- and its stock movements, lens orders had no lab jobs, and new invoices lost
-- their tax snapshot. This file restores the complete behaviour.
--
-- Safe to re-run: create or replace, and unique index already exists in 0030.

create or replace function public.place_sale(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_org uuid := public.current_org();
  v_kind text := p->>'kind';
  v_cust uuid := (p->>'customer_id')::uuid;
  v_branch uuid := (p->>'branch_id')::uuid;
  v_rx_id uuid := (p->>'prescription_id')::uuid;
  v_qid uuid := (p->>'quotation_id')::uuid;
  v_rx jsonb; v_role text; v_maxdisc numeric;
  v_gst boolean := coalesce((select (value #>> '{}')::boolean from org_settings where org_id = public.current_org() and key = 'gst_enabled'), true);
  v_lead int := coalesce((select (value #>> '{}')::int from org_settings where org_id = public.current_org() and key = 'lab_lead_days'), 5);
  v_supply_type text := coalesce(nullif(p->>'supply_type',''), 'intrastate');
  v_state_of_supply text := coalesce(nullif(p->>'state_of_supply',''), 'Tamil Nadu');
  v_recipient_gstin text := nullif(trim(coalesce(p->>'recipient_gstin','')), '');
  v_idem uuid := nullif(nullif(p->>'idempotency_key', ''), '')::uuid;
  v_id uuid; v_code text; v_lid uuid; l jsonb; n int := 0;
  v_type text; v_qty int; v_disc numeric; v_unit numeric; v_tax numeric; v_desc text; v_det text;
  v_hsn text; v_pmode text;
  v_taxable numeric; v_tax_amt numeric; v_cgst_p numeric; v_sgst_p numeric; v_igst_p numeric;
  v_cgst_a numeric; v_sgst_a numeric; v_igst_a numeric; v_tot numeric;
  v_sub numeric := 0; v_grand numeric := 0; v_taxable_tot numeric := 0;
  v_cgst_tot numeric := 0; v_sgst_tot numeric := 0; v_igst_tot numeric := 0;
  v_lab boolean := false; v_pkind text; v_fdesc text; v_fpid uuid;
  v_pid uuid; v_have int; v_pkg lens_packages%rowtype; v_opts uuid[]; v_optsum numeric; v_optnames text;
  v_pay numeric := coalesce((p->'payment'->>'amount')::numeric, 0);
begin
  if v_org is null then raise exception 'Only approved staff can create sales'; end if;
  if v_kind not in ('quotation','order') then raise exception 'Unknown sale type'; end if;

  -- Replay: return the original sale instead of creating a second one.
  if v_idem is not null then
    select id, code into v_id, v_code
      from sales where org_id = v_org and idempotency_key = v_idem limit 1;
    if v_id is not null then
      return jsonb_build_object('id', v_id, 'code', v_code, 'idempotent', true);
    end if;
  end if;

  select role_key into v_role from profiles where id = auth.uid();
  v_maxdisc := coalesce((select (value #>> '{}')::numeric from org_settings where org_id = v_org and key = 'max_staff_discount_pct'), 10);
  if not exists (select 1 from customers where id = v_cust) then raise exception 'Choose a customer'; end if;
  if not exists (select 1 from branches where id = v_branch) then raise exception 'Choose a branch'; end if;
  if v_rx_id is not null then
    select to_jsonb(r) into v_rx from prescriptions r where r.id = v_rx_id and r.customer_id = v_cust;
    if v_rx is null then raise exception 'That prescription does not belong to this customer'; end if;
  end if;
  if v_qid is not null and not exists (select 1 from sales where id = v_qid and kind = 'quotation' and status in ('draft','sent')) then
    raise exception 'That quotation can no longer be converted'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  begin
    insert into sales (branch_id, kind, customer_id, prescription_id, rx_snapshot, source_quotation_id,
      status, notes, gst_applied, supply_type, state_of_supply, recipient_gstin, valid_until, idempotency_key)
    values (v_branch, v_kind, v_cust, v_rx_id, v_rx, v_qid, 'draft', nullif(p->>'notes',''),
      v_gst, v_supply_type, v_state_of_supply, v_recipient_gstin,
      case when v_kind = 'quotation' then coalesce((p->>'valid_until')::date,
        current_date + coalesce((select (value #>> '{}')::int from org_settings where org_id = v_org and key = 'quotation_valid_days'), 14)) end,
      v_idem)
    returning id, code into v_id, v_code;
  exception when unique_violation then
    -- Two requests with the same key arrived together; the winner owns the sale.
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
    n := n + 1; v_type := l->>'line_type'; v_pid := null; v_det := null; v_opts := '{}';
    v_hsn := null; v_pmode := 'inclusive';
    v_qty := greatest(1, coalesce((l->>'qty')::int, 1));
    v_disc := coalesce((l->>'discount_pct')::numeric, 0);
    if v_disc < 0 or v_disc > 100 then raise exception 'Discount must be between 0 and 100'; end if;
    if v_disc > v_maxdisc and coalesce(v_role,'') not in ('owner','admin')
      then raise exception 'Discounts above % percent need an owner or admin', v_maxdisc; end if;

    if v_type = 'lens' then
      select * into v_pkg from lens_packages where id = (l->>'lens_package_id')::uuid and status = 'active';
      if not found then raise exception 'Choose an active lens package'; end if;
      v_opts := array(select jsonb_array_elements_text(coalesce(l->'option_ids','[]'::jsonb))::uuid);
      select coalesce(sum(price),0), string_agg(name, ', ' order by display_order)
        into v_optsum, v_optnames from lens_options where id = any(v_opts) and status = 'active';
      v_unit := v_pkg.base_price + v_optsum; v_tax := v_pkg.tax_pct;
      v_desc := v_pkg.name || ' lenses'; v_det := v_optnames;
      v_hsn := '900150'; v_pmode := 'inclusive'; v_lab := true;

    elsif v_type in ('product','accessory') then
      v_pid := (l->>'product_id')::uuid;
      select p2.selling_price, p2.tax_pct, trim(coalesce(b.name,'') || ' ' || p2.model),
             p2.kind, coalesce(p2.hsn,''), p2.price_mode
        into v_unit, v_tax, v_desc, v_pkind, v_hsn, v_pmode
        from products p2 left join brands b on b.id = p2.brand_id
       where p2.id = v_pid and p2.status = 'active';
      if v_unit is null then raise exception 'An item in the bag is no longer available'; end if;
      if v_pkind in ('frame','sunglass') then v_fdesc := v_desc; v_fpid := v_pid; end if;
      if v_kind = 'order' then
        select qty into v_have from stock where branch_id = v_branch and product_id = v_pid;
        v_have := coalesce(v_have, 0);
        if v_have < v_qty then raise exception 'Not enough stock for % (only % here)', v_desc, v_have; end if;
      end if;

    elsif v_type = 'service' then
      v_unit := (l->>'unit_price')::numeric; v_tax := coalesce((l->>'tax_pct')::numeric, 18);
      v_desc := nullif(trim(l->>'description'), '');
      if v_desc is null or v_unit is null or v_unit < 0
        then raise exception 'Service items need a name and a price'; end if;
      v_hsn := '999999'; v_pmode := 'exclusive';
    else raise exception 'Unknown item type: %', v_type;
    end if;

    if not v_gst then v_tax := 0; end if;

    if v_pmode = 'exclusive' then
      v_taxable := round(v_qty * v_unit * (1 - v_disc/100), 2);
      v_tax_amt := round(v_taxable * v_tax / 100, 2);
      v_tot     := v_taxable + v_tax_amt;
      v_sub     := v_sub + round(v_qty * v_unit * (1 + v_tax/100), 2);
    else
      v_tot     := round(v_qty * v_unit * (1 - v_disc/100), 2);
      v_taxable := case when v_tax > 0 then round(v_tot / (1 + v_tax/100), 2) else v_tot end;
      v_tax_amt := v_tot - v_taxable;
      v_sub     := v_sub + v_qty * v_unit;
    end if;

    if v_gst and v_supply_type = 'intrastate' then
      v_cgst_p := v_tax/2; v_sgst_p := v_tax/2; v_igst_p := 0;
      v_cgst_a := round(v_tax_amt/2, 2); v_sgst_a := v_tax_amt - round(v_tax_amt/2,2); v_igst_a := 0;
    elsif v_gst then
      v_cgst_p := 0; v_sgst_p := 0; v_igst_p := v_tax;
      v_cgst_a := 0; v_sgst_a := 0; v_igst_a := v_tax_amt;
    else
      v_cgst_p := 0; v_sgst_p := 0; v_igst_p := 0;
      v_cgst_a := 0; v_sgst_a := 0; v_igst_a := 0;
    end if;

    v_grand       := v_grand + v_tot;
    v_taxable_tot := v_taxable_tot + v_taxable;
    v_cgst_tot    := v_cgst_tot + v_cgst_a;
    v_sgst_tot    := v_sgst_tot + v_sgst_a;
    v_igst_tot    := v_igst_tot + v_igst_a;

    insert into sale_lines (sale_id, line_no, line_type, product_id, lens_package_id, option_ids,
      description, details, qty, unit_price, discount_pct, tax_pct, line_total,
      hsn, price_mode, taxable_value, cgst_pct, cgst_amt, sgst_pct, sgst_amt, igst_pct, igst_amt)
    values (v_id, n, v_type, v_pid,
      case when v_type = 'lens' then v_pkg.id end, v_opts,
      v_desc, v_det, v_qty, v_unit, v_disc, v_tax, v_tot,
      v_hsn, v_pmode, v_taxable, v_cgst_p, v_cgst_a, v_sgst_p, v_sgst_a, v_igst_p, v_igst_a)
    returning id into v_lid;

    if v_kind = 'order' and v_pid is not null then
      insert into stock_movements (branch_id, product_id, delta, reason, note)
      values (v_branch, v_pid, -v_qty, 'sale', v_code);
    end if;

    if v_kind = 'order' and v_type = 'lens' then
      insert into lab_orders (branch_id, sale_id, sale_line_id, customer_id,
        lens_package_id, lens_desc, lens_details, frame_desc, frame_product_id,
        rx_code, od_sph, od_cyl, od_axis, od_add, os_sph, os_cyl, os_axis, os_add,
        pd_far, pd_near, due_date)
      values (v_branch, v_id, v_lid, v_cust, v_pkg.id, v_desc, v_det, v_fdesc, v_fpid,
        v_rx->>'rx_code',
        (v_rx->>'od_sph')::numeric, (v_rx->>'od_cyl')::numeric,
        (v_rx->>'od_axis')::int,    (v_rx->>'od_add')::numeric,
        (v_rx->>'os_sph')::numeric, (v_rx->>'os_cyl')::numeric,
        (v_rx->>'os_axis')::int,    (v_rx->>'os_add')::numeric,
        (v_rx->>'pd_far')::numeric, (v_rx->>'pd_near')::numeric,
        current_date + v_lead);
    end if;
  end loop;

  if v_kind = 'order' and v_lab and v_rx is null
    then raise exception 'Lens orders need a prescription. Add one first.'; end if;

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
    status         = case when v_kind = 'quotation' then 'draft'
                          when v_lab then 'lab_pending' else 'ready' end
  where id = v_id;

  if v_qid is not null then update sales set status = 'converted' where id = v_qid; end if;
  if v_kind = 'order' and v_pay > 0 then
    insert into payments (sale_id, amount, method, reference)
    values (v_id, v_pay, coalesce(p->'payment'->>'method','cash'),
      nullif(p->'payment'->>'reference',''));
  end if;

  return jsonb_build_object('id', v_id, 'code', v_code);
end $$;

-- >>> 20261217000030_roles_audit_consent.sql
-- 20261217000030: Role checks, audit coverage, consent and phone history.
-- Complements the earlier 0041/0042 fix sets. Safe to re-run.

-- ── 1. Shared role helper ────────────────────────────────────────────────────
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles
     where id = auth.uid()
       and org_id = public.current_org()
       and coalesce(deactivated, false) = false
       and role_key in ('owner','admin')
  )
$$;

-- ── 2. Refunds need owner/admin (RBAC-003) ──────────────────────────────────
-- create_credit_note is security definer and previously only checked
-- current_org(), so an optometrist (or any staff) could issue a cash refund
-- and restock saleable inventory. The trigger also covers direct inserts.
create or replace function public.credit_notes_role_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Only an owner or admin can issue a refund or credit note.';
  end if;
  return new;
end $$;
drop trigger if exists trg_credit_notes_role_guard on credit_notes;
create trigger trg_credit_notes_role_guard
  before insert on credit_notes
  for each row execute function public.credit_notes_role_guard();

-- ── 3. Audit privileged configuration and staff changes (RBAC-008, T-03) ────
drop trigger if exists trg_profiles_audit on profiles;
create trigger trg_profiles_audit after insert or update or delete on profiles
  for each row execute function public.audit_row();

create or replace function public.audit_settings_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (org_id, table_name, row_id, action, old_data, new_data)
  values (coalesce(new.org_id, old.org_id), 'org_settings', null, tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
drop trigger if exists trg_org_settings_audit on org_settings;
create trigger trg_org_settings_audit after insert or update or delete on org_settings
  for each row execute function public.audit_settings_row();

-- ── 4. Consent history (CRM-015) ────────────────────────────────────────────
create table if not exists consent_events (
  id bigserial primary key,
  org_id uuid not null default public.current_org() references organizations(id),
  customer_id uuid not null references customers(id) on delete cascade,
  channel text not null default 'whatsapp',
  opted_in boolean not null,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);
alter table consent_events enable row level security;
drop policy if exists consent_events_read on consent_events;
create policy consent_events_read on consent_events for select
  using (org_id = public.current_org());
drop policy if exists consent_events_insert on consent_events;
create policy consent_events_insert on consent_events for insert
  with check (org_id = public.current_org());

-- ── 5. Mobile-number history (CRM-011) ──────────────────────────────────────
create table if not exists customer_phone_history (
  id bigserial primary key,
  org_id uuid not null default public.current_org() references organizations(id),
  customer_id uuid not null references customers(id) on delete cascade,
  old_phone text, new_phone text,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);
alter table customer_phone_history enable row level security;
drop policy if exists phone_history_read on customer_phone_history;
create policy phone_history_read on customer_phone_history for select
  using (org_id = public.current_org());
drop policy if exists phone_history_insert on customer_phone_history;
create policy phone_history_insert on customer_phone_history for insert
  with check (org_id = public.current_org());

-- >>> 20261218000000_recover_out_of_band_features.sql
-- Recover out-of-band production objects onto fresh installs (fresh ≡ prod).
--
-- GENERATED by scripts/sql-build-recovery-migration.mjs from
-- docs/sql/backup/prod-schema-2026-11-24.sql (production schema dump,
-- 2026-11-24). Regenerate instead of hand-editing.
--
-- Scope: every public-schema object that exists in production but is created by
-- no file in supabase/migrations/ — i.e. work done out-of-band on production:
--   * customer notifications (2 tables + own/read/update policies)
--   * family-member request workflow (1 table, 4 policies, 4 functions)
--   * PALRE lens-compatibility / recommendation engine (9 tables, 1 view,
--     guards + validators, sequences)
--   * portal read policies on catalogue tables (appointments, cart_items,
--     loyalty_ledger, payments, prescriptions, sale_lines, sales)
--   * legacy numbering sequences (customer/prescription/vision/household/;
--     eye-examination)
-- plus their columns, constraints, indexes, triggers, RLS policies, functions,;
-- grants and sequences.
--
-- EXCLUDED on purpose (see docs/sql/OPEN_ISSUES.md):
--   * stock_transfers, stock_transfer_lines, user_branches and every object
--     created by supabase/migrations/disabled/ — the quarantined multi_branch
--     model (disabled/README.md: "Do not move them back ... or apply them to
--     any environment"). These remain production-only until a cleanup decision.
--   * family_members production-only columns/policies/triggers (dual model,
--     0 rows in prod) — pending a model decision.
--   * platform_admins/rate_limits anon+authenticated grants — hardening gaps
--     fixed by 20261217000000_fix_schema_drift.sql instead.
--
-- Repeat-safe: safe on a fresh install, on production (objects exist there
-- already) and twice in a row.
-- tables + row level security ─────────────────────────────────────────────────
-- 13 out-of-band feature tables (CREATE TABLE IF NOT EXISTS + ENABLE ROW LEVEL SECURITY)
CREATE TABLE IF NOT EXISTS "public"."customer_notification_preferences" (
    "customer_id" "uuid" NOT NULL,
    "order_updates" boolean DEFAULT true NOT NULL,
    "prescription_reminders" boolean DEFAULT true NOT NULL,
    "loyalty_updates" boolean DEFAULT true NOT NULL,
    "appointment_updates" boolean DEFAULT true NOT NULL,
    "promotions" boolean DEFAULT false NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);
CREATE TABLE IF NOT EXISTS "public"."customer_notifications" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "customer_id" "uuid" NOT NULL,
    "notification_type" "text" NOT NULL,
    "title" "text" NOT NULL,
    "body" "text" NOT NULL,
    "href" "text",
    "source_key" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "read_at" timestamp with time zone,
    CONSTRAINT "customer_notifications_notification_type_check" CHECK (("notification_type" = ANY (ARRAY['order'::"text", 'prescription'::"text", 'appointment'::"text", 'loyalty'::"text", 'system'::"text"])))
);
CREATE TABLE IF NOT EXISTS "public"."family_member_requests" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "customer_id" "uuid" NOT NULL,
    "member_name" "text" NOT NULL,
    "member_phone" "text" NOT NULL,
    "relationship" "text" NOT NULL,
    "notes" "text",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "reviewed_at" timestamp with time zone,
    "reviewed_by" "uuid",
    CONSTRAINT "family_member_requests_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'approved'::"text", 'rejected'::"text"])))
);
CREATE TABLE IF NOT EXISTS "public"."lens_compatibility_evaluation_candidates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "evaluation_run_id" "uuid" NOT NULL,
    "lens_package_id" "uuid" NOT NULL,
    "manufacturer_sku_snapshot" "text",
    "candidate_position" integer NOT NULL,
    "eligible" boolean NOT NULL,
    "match_type" "text" NOT NULL,
    "matched_rule_id" "uuid",
    "matched_option_combination_id" "uuid",
    "preference_score" numeric(8,2),
    "od_result" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "os_result" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "reason_details" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "lens_compatibility_evaluation_candidat_candidate_position_check" CHECK (("candidate_position" > 0)),
    CONSTRAINT "lens_compatibility_evaluation_candidates_check" CHECK (((("eligible" = true) AND ("match_type" = ANY (ARRAY['exact'::"text", 'nearest_eligible'::"text"]))) OR (("eligible" = false) AND ("match_type" = 'ineligible'::"text")))),
    CONSTRAINT "lens_compatibility_evaluation_candidates_match_type_check" CHECK (("match_type" = ANY (ARRAY['exact'::"text", 'nearest_eligible'::"text", 'ineligible'::"text"]))),
    CONSTRAINT "lens_compatibility_evaluation_candidates_od_result_check" CHECK (("jsonb_typeof"("od_result") = 'object'::"text")),
    CONSTRAINT "lens_compatibility_evaluation_candidates_os_result_check" CHECK (("jsonb_typeof"("os_result") = 'object'::"text")),
    CONSTRAINT "lens_compatibility_evaluation_candidates_reason_details_check" CHECK (("jsonb_typeof"("reason_details") = 'array'::"text"))
);
CREATE TABLE IF NOT EXISTS "public"."lens_compatibility_evaluation_runs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "prescription_id" "uuid" NOT NULL,
    "design_family" "text" NOT NULL,
    "result_status" "text" NOT NULL,
    "preferred_index" numeric(4,2),
    "measurements" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "engine_version" "text" DEFAULT 'palre-3.2.0'::"text" NOT NULL,
    "evaluated_by" "uuid" NOT NULL,
    "evaluated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "lens_compatibility_evaluation_runs_design_family_check" CHECK (("design_family" = ANY (ARRAY['SV'::"text", 'BF'::"text", 'PROG'::"text", 'OCC'::"text"]))),
    CONSTRAINT "lens_compatibility_evaluation_runs_measurements_check" CHECK (("jsonb_typeof"("measurements") = 'object'::"text")),
    CONSTRAINT "lens_compatibility_evaluation_runs_preferred_index_check" CHECK ((("preferred_index" IS NULL) OR (("preferred_index" >= 1.00) AND ("preferred_index" <= 2.00)))),
    CONSTRAINT "lens_compatibility_evaluation_runs_result_status_check" CHECK (("result_status" = ANY (ARRAY['exact_match'::"text", 'nearest_eligible_match'::"text", 'no_eligible_match'::"text"])))
);
CREATE TABLE IF NOT EXISTS "public"."lens_package_compatibility_rules" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "lens_package_id" "uuid" NOT NULL,
    "rule_code" "text" NOT NULL,
    "design_family" "text" NOT NULL,
    "sph_min" numeric(6,2),
    "sph_max" numeric(6,2),
    "cyl_min" numeric(6,2),
    "cyl_max" numeric(6,2),
    "cylinder_convention" "text" NOT NULL,
    "add_min" numeric(5,2),
    "add_max" numeric(5,2),
    "required_measurements" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "required_rx_fields" "text"[] DEFAULT ARRAY['od.sph'::"text", 'os.sph'::"text"] NOT NULL,
    "manufacturer_constraints" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "verification_status" "text" DEFAULT 'pending_review'::"text" NOT NULL,
    "manufacturer_source_ref" "text",
    "verified_at" timestamp with time zone,
    "verified_by" "uuid",
    "rule_version" integer DEFAULT 1 NOT NULL,
    "effective_from" "date",
    "effective_to" "date",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    CONSTRAINT "lens_package_compatibility_rules_check" CHECK ((("sph_min" IS NULL) OR ("sph_max" IS NULL) OR ("sph_min" <= "sph_max"))),
    CONSTRAINT "lens_package_compatibility_rules_check1" CHECK ((("cyl_min" IS NULL) OR ("cyl_max" IS NULL) OR ("cyl_min" <= "cyl_max"))),
    CONSTRAINT "lens_package_compatibility_rules_check2" CHECK ((("add_min" IS NULL) OR ("add_max" IS NULL) OR ("add_min" <= "add_max"))),
    CONSTRAINT "lens_package_compatibility_rules_check3" CHECK ((("effective_to" IS NULL) OR ("effective_from" IS NULL) OR ("effective_to" >= "effective_from"))),
    CONSTRAINT "lens_package_compatibility_rules_check4" CHECK ((("verification_status" <> 'verified'::"text") OR ((NULLIF(TRIM(BOTH FROM COALESCE("manufacturer_source_ref", ''::"text")), ''::"text") IS NOT NULL) AND ("verified_at" IS NOT NULL) AND ("verified_by" IS NOT NULL)))),
    CONSTRAINT "lens_package_compatibility_rules_cylinder_convention_check" CHECK (("cylinder_convention" = ANY (ARRAY['minus'::"text", 'plus'::"text"]))),
    CONSTRAINT "lens_package_compatibility_rules_design_family_check" CHECK (("design_family" = ANY (ARRAY['SV'::"text", 'BF'::"text", 'PROG'::"text", 'OCC'::"text"]))),
    CONSTRAINT "lens_package_compatibility_rules_rule_version_check" CHECK (("rule_version" > 0)),
    CONSTRAINT "lens_package_compatibility_rules_verification_status_check" CHECK (("verification_status" = ANY (ARRAY['pending_review'::"text", 'verified'::"text", 'rejected'::"text", 'superseded'::"text"])))
);
CREATE TABLE IF NOT EXISTS "public"."lens_package_option_combination_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "combination_id" "uuid" NOT NULL,
    "package_option_eligibility_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);
CREATE TABLE IF NOT EXISTS "public"."lens_package_option_combinations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "lens_package_id" "uuid" NOT NULL,
    "combination_code" "text" NOT NULL,
    "verification_status" "text" DEFAULT 'pending_review'::"text" NOT NULL,
    "manufacturer_source_ref" "text",
    "verified_at" timestamp with time zone,
    "verified_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "lens_package_option_combinations_check" CHECK ((("verification_status" <> 'verified'::"text") OR ((NULLIF(TRIM(BOTH FROM COALESCE("manufacturer_source_ref", ''::"text")), ''::"text") IS NOT NULL) AND ("verified_at" IS NOT NULL) AND ("verified_by" IS NOT NULL)))),
    CONSTRAINT "lens_package_option_combinations_verification_status_check" CHECK (("verification_status" = ANY (ARRAY['pending_review'::"text", 'verified'::"text", 'rejected'::"text", 'superseded'::"text"])))
);
CREATE TABLE IF NOT EXISTS "public"."lens_package_option_eligibility" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "lens_package_id" "uuid" NOT NULL,
    "lens_option_id" "uuid" NOT NULL,
    "inclusion_type" "text" DEFAULT 'optional'::"text" NOT NULL,
    "price_override" numeric(10,2),
    "verification_status" "text" DEFAULT 'pending_review'::"text" NOT NULL,
    "manufacturer_source_ref" "text",
    "verified_at" timestamp with time zone,
    "verified_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "lens_package_option_eligibility_check" CHECK ((("verification_status" <> 'verified'::"text") OR ((NULLIF(TRIM(BOTH FROM COALESCE("manufacturer_source_ref", ''::"text")), ''::"text") IS NOT NULL) AND ("verified_at" IS NOT NULL) AND ("verified_by" IS NOT NULL)))),
    CONSTRAINT "lens_package_option_eligibility_inclusion_type_check" CHECK (("inclusion_type" = ANY (ARRAY['included'::"text", 'optional'::"text", 'not_available'::"text"]))),
    CONSTRAINT "lens_package_option_eligibility_price_override_check" CHECK ((("price_override" IS NULL) OR ("price_override" >= (0)::numeric))),
    CONSTRAINT "lens_package_option_eligibility_verification_status_check" CHECK (("verification_status" = ANY (ARRAY['pending_review'::"text", 'verified'::"text", 'rejected'::"text", 'superseded'::"text"])))
);
CREATE TABLE IF NOT EXISTS "public"."palre_fulfilment_snapshots" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "lens_package_id" "uuid" NOT NULL,
    "prescription_fingerprint" "text" NOT NULL,
    "branch_id" "uuid",
    "source_system" "text" NOT NULL,
    "match_scope" "text" NOT NULL,
    "status" "text" NOT NULL,
    "od_available" boolean,
    "os_available" boolean,
    "available_quantity" integer,
    "lead_time_days" integer,
    "source_snapshot_ref" "text" NOT NULL,
    "snapshot_at" timestamp with time zone NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "palre_fulfilment_snapshots_available_quantity_check" CHECK ((("available_quantity" IS NULL) OR ("available_quantity" >= 0))),
    CONSTRAINT "palre_fulfilment_snapshots_check" CHECK (("expires_at" > "snapshot_at")),
    CONSTRAINT "palre_fulfilment_snapshots_lead_time_days_check" CHECK ((("lead_time_days" IS NULL) OR ("lead_time_days" >= 0))),
    CONSTRAINT "palre_fulfilment_snapshots_match_scope_check" CHECK (("match_scope" = ANY (ARRAY['exact_prescription'::"text", 'package_only'::"text"]))),
    CONSTRAINT "palre_fulfilment_snapshots_source_system_check" CHECK (("source_system" = 'lpims'::"text")),
    CONSTRAINT "palre_fulfilment_snapshots_status_check" CHECK (("status" = ANY (ARRAY['available'::"text", 'partial'::"text", 'not_available'::"text", 'unknown'::"text"])))
);
CREATE TABLE IF NOT EXISTS "public"."palre_recommendation_candidates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "recommendation_run_id" "uuid" NOT NULL,
    "lens_package_id" "uuid" NOT NULL,
    "candidate_position" integer NOT NULL,
    "tier" "text",
    "match_type" "text" NOT NULL,
    "candidate_snapshot" "jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "palre_recommendation_candidates_candidate_position_check" CHECK (("candidate_position" > 0)),
    CONSTRAINT "palre_recommendation_candidates_candidate_snapshot_check" CHECK (("jsonb_typeof"("candidate_snapshot") = 'object'::"text")),
    CONSTRAINT "palre_recommendation_candidates_match_type_check" CHECK (("match_type" = ANY (ARRAY['exact'::"text", 'nearest_eligible'::"text"]))),
    CONSTRAINT "palre_recommendation_candidates_tier_check" CHECK ((("tier" IS NULL) OR ("tier" = ANY (ARRAY['good'::"text", 'better'::"text", 'best'::"text", 'premium'::"text"]))))
);
CREATE TABLE IF NOT EXISTS "public"."palre_recommendation_events" (
    "id" bigint NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "recommendation_run_id" "uuid" NOT NULL,
    "event_type" "text" NOT NULL,
    "actor_id" "uuid",
    "event_payload" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "palre_recommendation_events_event_payload_check" CHECK (("jsonb_typeof"("event_payload") = 'object'::"text"))
);
CREATE TABLE IF NOT EXISTS "public"."palre_recommendation_runs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" DEFAULT "public"."current_org"() NOT NULL,
    "prescription_id" "uuid" NOT NULL,
    "status" "text" NOT NULL,
    "compatibility_run_ids" "uuid"[] DEFAULT '{}'::"uuid"[] NOT NULL,
    "recommendation_snapshot" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "engine_version" "text" DEFAULT 'palre-3.3.0'::"text" NOT NULL,
    "created_by" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "expires_at" timestamp with time zone,
    CONSTRAINT "palre_recommendation_runs_recommendation_snapshot_check" CHECK (("jsonb_typeof"("recommendation_snapshot") = 'object'::"text")),
    CONSTRAINT "palre_recommendation_runs_status_check" CHECK (("status" = ANY (ARRAY['awaiting_optometrist_review'::"text", 'no_eligible_match'::"text", 'superseded'::"text", 'expired'::"text"])))
);
ALTER TABLE "public"."customer_notification_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."customer_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."family_member_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."lens_compatibility_evaluation_candidates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."lens_compatibility_evaluation_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."lens_package_compatibility_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."lens_package_option_combination_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."lens_package_option_combinations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."lens_package_option_eligibility" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."palre_fulfilment_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."palre_recommendation_candidates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."palre_recommendation_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."palre_recommendation_runs" ENABLE ROW LEVEL SECURITY;

-- columns added to existing tables ────────────────────────────────────────────
-- family_members was created in 0016 with a different shape; the family-link features below use these columns.
alter table public.family_members add column if not exists primary_customer_id uuid references public.customers(id) on delete cascade;
alter table public.family_members add column if not exists member_customer_id uuid references public.customers(id) on delete cascade;
alter table public.family_members add column if not exists member_label text;
alter table public.family_members add column if not exists is_active boolean not null default true;
create unique index if not exists family_members_primary_member_uq on public.family_members (primary_customer_id, member_customer_id);
alter table public.brands add column if not exists manufacturer_status text default 'unverified'::text not null;
alter table public.brands add column if not exists manufacturer_source_ref text;
alter table public.brands add column if not exists manufacturer_verified_at timestamp with time zone;
alter table public.brands add column if not exists manufacturer_verified_by uuid;
alter table public.cart_items add column if not exists lens_package_id uuid;
alter table public.cart_items add column if not exists option_ids uuid[] default '{}'::uuid[] not null;
alter table public.cart_items add column if not exists rx_snapshot jsonb;
alter table public.lens_packages add column if not exists manufacturer_brand_id uuid;
alter table public.lens_packages add column if not exists manufacturer_sku text;
alter table public.lens_packages add column if not exists manufacturer_design_code text;
alter table public.lens_packages add column if not exists material_code text;
alter table public.lens_packages add column if not exists catalog_verification_status text default 'not_verified'::text not null;
alter table public.lens_packages add column if not exists manufacturer_source_ref text;
alter table public.lens_packages add column if not exists specification_verified_at timestamp with time zone;
alter table public.lens_packages add column if not exists specification_verified_by uuid;
alter table public.lens_packages add column if not exists catalog_version integer default 1 not null;
alter table public.lens_packages add column if not exists palre_tier text;
alter table public.prescriptions add column if not exists cylinder_convention text default 'unknown'::text not null;
alter table public.sale_lines add column if not exists warranty_until date;
alter table public.sale_lines add column if not exists warranty_terms text;
alter table public.staff_invitations add column if not exists branch_ids uuid[] default '{}'::uuid[] not null;
alter table public.staff_invitations add column if not exists accepted_user_id uuid;

-- constraints ─────────────────────────────────────────────────────────────────
-- FK / PK / checks not carried inside CREATE TABLE — existence-guarded
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cart_items_customer_id_product_id_lens_package_id_key' and conrelid = 'cart_items'::regclass) then
    ALTER TABLE ONLY "public"."cart_items" ADD CONSTRAINT "cart_items_customer_id_product_id_lens_package_id_key" UNIQUE ("customer_id", "product_id", "lens_package_id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'customer_notification_preferences_pkey' and conrelid = 'customer_notification_preferences'::regclass) then
    ALTER TABLE ONLY "public"."customer_notification_preferences" ADD CONSTRAINT "customer_notification_preferences_pkey" PRIMARY KEY ("customer_id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'customer_notifications_customer_id_source_key_key' and conrelid = 'customer_notifications'::regclass) then
    ALTER TABLE ONLY "public"."customer_notifications" ADD CONSTRAINT "customer_notifications_customer_id_source_key_key" UNIQUE ("customer_id", "source_key");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'customer_notifications_pkey' and conrelid = 'customer_notifications'::regclass) then
    ALTER TABLE ONLY "public"."customer_notifications" ADD CONSTRAINT "customer_notifications_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'family_member_requests_pkey' and conrelid = 'family_member_requests'::regclass) then
    ALTER TABLE ONLY "public"."family_member_requests" ADD CONSTRAINT "family_member_requests_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_candidates_pkey' and conrelid = 'lens_compatibility_evaluation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_candidates" ADD CONSTRAINT "lens_compatibility_evaluation_candidates_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_org_id_evaluation_run_id_cand_key' and conrelid = 'lens_compatibility_evaluation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_candidates" ADD CONSTRAINT "lens_compatibility_evaluation_org_id_evaluation_run_id_cand_key" UNIQUE ("org_id", "evaluation_run_id", "candidate_position");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_org_id_evaluation_run_id_lens_key' and conrelid = 'lens_compatibility_evaluation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_candidates" ADD CONSTRAINT "lens_compatibility_evaluation_org_id_evaluation_run_id_lens_key" UNIQUE ("org_id", "evaluation_run_id", "lens_package_id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_runs_org_id_id_key' and conrelid = 'lens_compatibility_evaluation_runs'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_runs" ADD CONSTRAINT "lens_compatibility_evaluation_runs_org_id_id_key" UNIQUE ("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_runs_pkey' and conrelid = 'lens_compatibility_evaluation_runs'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_runs" ADD CONSTRAINT "lens_compatibility_evaluation_runs_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_compatibility_ru_org_id_lens_package_id_rule_c_key' and conrelid = 'lens_package_compatibility_rules'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_compatibility_rules" ADD CONSTRAINT "lens_package_compatibility_ru_org_id_lens_package_id_rule_c_key" UNIQUE ("org_id", "lens_package_id", "rule_code", "rule_version");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_compatibility_rules_pkey' and conrelid = 'lens_package_compatibility_rules'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_compatibility_rules" ADD CONSTRAINT "lens_package_compatibility_rules_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combinati_org_id_combination_id_package_key' and conrelid = 'lens_package_option_combination_items'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combination_items" ADD CONSTRAINT "lens_package_option_combinati_org_id_combination_id_package_key" UNIQUE ("org_id", "combination_id", "package_option_eligibility_id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combinati_org_id_lens_package_id_combin_key' and conrelid = 'lens_package_option_combinations'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combinations" ADD CONSTRAINT "lens_package_option_combinati_org_id_lens_package_id_combin_key" UNIQUE ("org_id", "lens_package_id", "combination_code");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combination_items_pkey' and conrelid = 'lens_package_option_combination_items'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combination_items" ADD CONSTRAINT "lens_package_option_combination_items_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combinations_org_id_id_key' and conrelid = 'lens_package_option_combinations'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combinations" ADD CONSTRAINT "lens_package_option_combinations_org_id_id_key" UNIQUE ("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combinations_pkey' and conrelid = 'lens_package_option_combinations'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combinations" ADD CONSTRAINT "lens_package_option_combinations_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_eligibili_org_id_lens_package_id_lens_o_key' and conrelid = 'lens_package_option_eligibility'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_eligibility" ADD CONSTRAINT "lens_package_option_eligibili_org_id_lens_package_id_lens_o_key" UNIQUE ("org_id", "lens_package_id", "lens_option_id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_eligibility_pkey' and conrelid = 'lens_package_option_eligibility'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_eligibility" ADD CONSTRAINT "lens_package_option_eligibility_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_fulfilment_snapshots_org_id_id_key' and conrelid = 'palre_fulfilment_snapshots'::regclass) then
    ALTER TABLE ONLY "public"."palre_fulfilment_snapshots" ADD CONSTRAINT "palre_fulfilment_snapshots_org_id_id_key" UNIQUE ("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_fulfilment_snapshots_pkey' and conrelid = 'palre_fulfilment_snapshots'::regclass) then
    ALTER TABLE ONLY "public"."palre_fulfilment_snapshots" ADD CONSTRAINT "palre_fulfilment_snapshots_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_candidat_org_id_recommendation_run_id__key' and conrelid = 'palre_recommendation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_candidates" ADD CONSTRAINT "palre_recommendation_candidat_org_id_recommendation_run_id__key" UNIQUE ("org_id", "recommendation_run_id", "lens_package_id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_candidat_org_id_recommendation_run_id_key1' and conrelid = 'palre_recommendation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_candidates" ADD CONSTRAINT "palre_recommendation_candidat_org_id_recommendation_run_id_key1" UNIQUE ("org_id", "recommendation_run_id", "candidate_position");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_candidates_pkey' and conrelid = 'palre_recommendation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_candidates" ADD CONSTRAINT "palre_recommendation_candidates_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_events_pkey' and conrelid = 'palre_recommendation_events'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_events" ADD CONSTRAINT "palre_recommendation_events_pkey" PRIMARY KEY ("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_runs_org_id_id_key' and conrelid = 'palre_recommendation_runs'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_runs" ADD CONSTRAINT "palre_recommendation_runs_org_id_id_key" UNIQUE ("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_runs_pkey' and conrelid = 'palre_recommendation_runs'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_runs" ADD CONSTRAINT "palre_recommendation_runs_pkey" PRIMARY KEY ("id");
  end if;
end $$;
-- Composite (org_id, id) foreign keys below need a matching unique index on each referenced table. Create it first when missing.
do $$ declare t text; begin
  foreach t in array array['brands', 'lens_compatibility_evaluation_runs', 'lens_options', 'lens_package_compatibility_rules', 'lens_package_option_combinations', 'lens_package_option_eligibility', 'lens_packages', 'palre_recommendation_runs', 'prescriptions'] loop
    if to_regclass('public.' || t) is not null and exists (select 1 from information_schema.columns where table_schema='public' and table_name=t and column_name='org_id') then
      execute format('create unique index if not exists %I on public.%I (org_id, id)', 'ux_' || t || '_org_id_id', t);
    end if;
  end loop;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cart_items_lens_package_id_fkey' and conrelid = 'cart_items'::regclass) then
    ALTER TABLE ONLY "public"."cart_items" ADD CONSTRAINT "cart_items_lens_package_id_fkey" FOREIGN KEY ("lens_package_id") REFERENCES "public"."lens_packages"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'customer_notification_preferences_customer_id_fkey' and conrelid = 'customer_notification_preferences'::regclass) then
    ALTER TABLE ONLY "public"."customer_notification_preferences" ADD CONSTRAINT "customer_notification_preferences_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'customer_notifications_customer_id_fkey' and conrelid = 'customer_notifications'::regclass) then
    ALTER TABLE ONLY "public"."customer_notifications" ADD CONSTRAINT "customer_notifications_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'customer_notifications_org_id_fkey' and conrelid = 'customer_notifications'::regclass) then
    ALTER TABLE ONLY "public"."customer_notifications" ADD CONSTRAINT "customer_notifications_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'family_member_requests_customer_id_fkey' and conrelid = 'family_member_requests'::regclass) then
    ALTER TABLE ONLY "public"."family_member_requests" ADD CONSTRAINT "family_member_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'family_member_requests_org_id_fkey' and conrelid = 'family_member_requests'::regclass) then
    ALTER TABLE ONLY "public"."family_member_requests" ADD CONSTRAINT "family_member_requests_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'family_member_requests_reviewed_by_fkey' and conrelid = 'family_member_requests'::regclass) then
    ALTER TABLE ONLY "public"."family_member_requests" ADD CONSTRAINT "family_member_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "auth"."users"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_can_org_id_evaluation_run_id_fkey' and conrelid = 'lens_compatibility_evaluation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_candidates" ADD CONSTRAINT "lens_compatibility_evaluation_can_org_id_evaluation_run_id_fkey" FOREIGN KEY ("org_id", "evaluation_run_id") REFERENCES "public"."lens_compatibility_evaluation_runs"("org_id", "id") ON DELETE RESTRICT;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_candi_org_id_lens_package_id_fkey' and conrelid = 'lens_compatibility_evaluation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_candidates" ADD CONSTRAINT "lens_compatibility_evaluation_candi_org_id_lens_package_id_fkey" FOREIGN KEY ("org_id", "lens_package_id") REFERENCES "public"."lens_packages"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_candi_org_id_matched_rule_id_fkey' and conrelid = 'lens_compatibility_evaluation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_candidates" ADD CONSTRAINT "lens_compatibility_evaluation_candi_org_id_matched_rule_id_fkey" FOREIGN KEY ("org_id", "matched_rule_id") REFERENCES "public"."lens_package_compatibility_rules"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_candidates_org_id_fkey' and conrelid = 'lens_compatibility_evaluation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_candidates" ADD CONSTRAINT "lens_compatibility_evaluation_candidates_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_org_id_matched_option_combin_fkey' and conrelid = 'lens_compatibility_evaluation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_candidates" ADD CONSTRAINT "lens_compatibility_evaluation_org_id_matched_option_combin_fkey" FOREIGN KEY ("org_id", "matched_option_combination_id") REFERENCES "public"."lens_package_option_combinations"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_runs_org_id_fkey' and conrelid = 'lens_compatibility_evaluation_runs'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_runs" ADD CONSTRAINT "lens_compatibility_evaluation_runs_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_compatibility_evaluation_runs_org_id_prescription_id_fkey' and conrelid = 'lens_compatibility_evaluation_runs'::regclass) then
    ALTER TABLE ONLY "public"."lens_compatibility_evaluation_runs" ADD CONSTRAINT "lens_compatibility_evaluation_runs_org_id_prescription_id_fkey" FOREIGN KEY ("org_id", "prescription_id") REFERENCES "public"."prescriptions"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_compatibility_rules_org_id_fkey' and conrelid = 'lens_package_compatibility_rules'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_compatibility_rules" ADD CONSTRAINT "lens_package_compatibility_rules_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_compatibility_rules_org_id_lens_package_id_fkey' and conrelid = 'lens_package_compatibility_rules'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_compatibility_rules" ADD CONSTRAINT "lens_package_compatibility_rules_org_id_lens_package_id_fkey" FOREIGN KEY ("org_id", "lens_package_id") REFERENCES "public"."lens_packages"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combinati_org_id_package_option_eligib_fkey' and conrelid = 'lens_package_option_combination_items'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combination_items" ADD CONSTRAINT "lens_package_option_combinati_org_id_package_option_eligib_fkey" FOREIGN KEY ("org_id", "package_option_eligibility_id") REFERENCES "public"."lens_package_option_eligibility"("org_id", "id") ON DELETE RESTRICT;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combination_item_org_id_combination_id_fkey' and conrelid = 'lens_package_option_combination_items'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combination_items" ADD CONSTRAINT "lens_package_option_combination_item_org_id_combination_id_fkey" FOREIGN KEY ("org_id", "combination_id") REFERENCES "public"."lens_package_option_combinations"("org_id", "id") ON DELETE RESTRICT;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combination_items_org_id_fkey' and conrelid = 'lens_package_option_combination_items'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combination_items" ADD CONSTRAINT "lens_package_option_combination_items_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combinations_org_id_fkey' and conrelid = 'lens_package_option_combinations'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combinations" ADD CONSTRAINT "lens_package_option_combinations_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_combinations_org_id_lens_package_id_fkey' and conrelid = 'lens_package_option_combinations'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_combinations" ADD CONSTRAINT "lens_package_option_combinations_org_id_lens_package_id_fkey" FOREIGN KEY ("org_id", "lens_package_id") REFERENCES "public"."lens_packages"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_eligibility_org_id_fkey' and conrelid = 'lens_package_option_eligibility'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_eligibility" ADD CONSTRAINT "lens_package_option_eligibility_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_eligibility_org_id_lens_option_id_fkey' and conrelid = 'lens_package_option_eligibility'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_eligibility" ADD CONSTRAINT "lens_package_option_eligibility_org_id_lens_option_id_fkey" FOREIGN KEY ("org_id", "lens_option_id") REFERENCES "public"."lens_options"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_package_option_eligibility_org_id_lens_package_id_fkey' and conrelid = 'lens_package_option_eligibility'::regclass) then
    ALTER TABLE ONLY "public"."lens_package_option_eligibility" ADD CONSTRAINT "lens_package_option_eligibility_org_id_lens_package_id_fkey" FOREIGN KEY ("org_id", "lens_package_id") REFERENCES "public"."lens_packages"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lens_packages_manufacturer_brand_tenant_fk' and conrelid = 'lens_packages'::regclass) then
    ALTER TABLE ONLY "public"."lens_packages" ADD CONSTRAINT "lens_packages_manufacturer_brand_tenant_fk" FOREIGN KEY ("org_id", "manufacturer_brand_id") REFERENCES "public"."brands"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_fulfilment_snapshots_branch_id_fkey' and conrelid = 'palre_fulfilment_snapshots'::regclass) then
    ALTER TABLE ONLY "public"."palre_fulfilment_snapshots" ADD CONSTRAINT "palre_fulfilment_snapshots_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_fulfilment_snapshots_org_id_fkey' and conrelid = 'palre_fulfilment_snapshots'::regclass) then
    ALTER TABLE ONLY "public"."palre_fulfilment_snapshots" ADD CONSTRAINT "palre_fulfilment_snapshots_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_fulfilment_snapshots_org_id_lens_package_id_fkey' and conrelid = 'palre_fulfilment_snapshots'::regclass) then
    ALTER TABLE ONLY "public"."palre_fulfilment_snapshots" ADD CONSTRAINT "palre_fulfilment_snapshots_org_id_lens_package_id_fkey" FOREIGN KEY ("org_id", "lens_package_id") REFERENCES "public"."lens_packages"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_candidat_org_id_recommendation_run_id_fkey' and conrelid = 'palre_recommendation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_candidates" ADD CONSTRAINT "palre_recommendation_candidat_org_id_recommendation_run_id_fkey" FOREIGN KEY ("org_id", "recommendation_run_id") REFERENCES "public"."palre_recommendation_runs"("org_id", "id") ON DELETE RESTRICT;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_candidates_org_id_fkey' and conrelid = 'palre_recommendation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_candidates" ADD CONSTRAINT "palre_recommendation_candidates_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_candidates_org_id_lens_package_id_fkey' and conrelid = 'palre_recommendation_candidates'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_candidates" ADD CONSTRAINT "palre_recommendation_candidates_org_id_lens_package_id_fkey" FOREIGN KEY ("org_id", "lens_package_id") REFERENCES "public"."lens_packages"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_events_org_id_fkey' and conrelid = 'palre_recommendation_events'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_events" ADD CONSTRAINT "palre_recommendation_events_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_events_org_id_recommendation_run_id_fkey' and conrelid = 'palre_recommendation_events'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_events" ADD CONSTRAINT "palre_recommendation_events_org_id_recommendation_run_id_fkey" FOREIGN KEY ("org_id", "recommendation_run_id") REFERENCES "public"."palre_recommendation_runs"("org_id", "id") ON DELETE RESTRICT;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_runs_org_id_fkey' and conrelid = 'palre_recommendation_runs'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_runs" ADD CONSTRAINT "palre_recommendation_runs_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'palre_recommendation_runs_org_id_prescription_id_fkey' and conrelid = 'palre_recommendation_runs'::regclass) then
    ALTER TABLE ONLY "public"."palre_recommendation_runs" ADD CONSTRAINT "palre_recommendation_runs_org_id_prescription_id_fkey" FOREIGN KEY ("org_id", "prescription_id") REFERENCES "public"."prescriptions"("org_id", "id");
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_invitations_accepted_user_id_fkey' and conrelid = 'staff_invitations'::regclass) then
    ALTER TABLE ONLY "public"."staff_invitations" ADD CONSTRAINT "staff_invitations_accepted_user_id_fkey" FOREIGN KEY ("accepted_user_id") REFERENCES "public"."profiles"("id");
  end if;
end $$;

-- indexes ─────────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS "brands_org_id_id_uq" ON "public"."brands" USING "btree" ("org_id", "id");
CREATE INDEX IF NOT EXISTS "customer_notifications_feed_idx" ON "public"."customer_notifications" USING "btree" ("customer_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "family_member_requests_customer_idx" ON "public"."family_member_requests" USING "btree" ("customer_id", "created_at" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "family_member_requests_one_pending_idx" ON "public"."family_member_requests" USING "btree" ("customer_id", "member_phone") WHERE ("status" = 'pending'::"text");
CREATE INDEX IF NOT EXISTS "lab_orders_patient_customer_idx" ON "public"."lab_orders" USING "btree" ("patient_customer_id");
CREATE UNIQUE INDEX IF NOT EXISTS "lens_options_org_id_id_uq" ON "public"."lens_options" USING "btree" ("org_id", "id");
CREATE INDEX IF NOT EXISTS "lens_package_compatibility_lookup_idx" ON "public"."lens_package_compatibility_rules" USING "btree" ("org_id", "lens_package_id", "design_family", "verification_status");
CREATE UNIQUE INDEX IF NOT EXISTS "lens_package_compatibility_rules_org_id_id_uq" ON "public"."lens_package_compatibility_rules" USING "btree" ("org_id", "id");
CREATE INDEX IF NOT EXISTS "lens_package_option_eligibility_lookup_idx" ON "public"."lens_package_option_eligibility" USING "btree" ("org_id", "lens_package_id", "verification_status");
CREATE UNIQUE INDEX IF NOT EXISTS "lens_package_option_eligibility_org_id_id_uq" ON "public"."lens_package_option_eligibility" USING "btree" ("org_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "lens_packages_manufacturer_sku_uq" ON "public"."lens_packages" USING "btree" ("org_id", "manufacturer_brand_id", "lower"(TRIM(BOTH FROM "manufacturer_sku"))) WHERE (("manufacturer_brand_id" IS NOT NULL) AND ("manufacturer_sku" IS NOT NULL) AND (TRIM(BOTH FROM "manufacturer_sku") <> ''::"text"));
CREATE UNIQUE INDEX IF NOT EXISTS "lens_packages_org_id_id_uq" ON "public"."lens_packages" USING "btree" ("org_id", "id");
CREATE INDEX IF NOT EXISTS "lens_packages_palre_gate_idx" ON "public"."lens_packages" USING "btree" ("org_id", "catalog_verification_status", "status", "design");
CREATE INDEX IF NOT EXISTS "palre_evaluation_candidates_run_idx" ON "public"."lens_compatibility_evaluation_candidates" USING "btree" ("org_id", "evaluation_run_id", "candidate_position");
CREATE INDEX IF NOT EXISTS "palre_evaluation_runs_rx_idx" ON "public"."lens_compatibility_evaluation_runs" USING "btree" ("org_id", "prescription_id", "evaluated_at" DESC);
CREATE INDEX IF NOT EXISTS "palre_fulfilment_lookup_idx" ON "public"."palre_fulfilment_snapshots" USING "btree" ("org_id", "prescription_fingerprint", "lens_package_id", "snapshot_at" DESC);
CREATE INDEX IF NOT EXISTS "palre_option_combination_items_parent_idx" ON "public"."lens_package_option_combination_items" USING "btree" ("org_id", "combination_id");
CREATE INDEX IF NOT EXISTS "palre_option_combinations_package_idx" ON "public"."lens_package_option_combinations" USING "btree" ("org_id", "lens_package_id", "verification_status");
CREATE INDEX IF NOT EXISTS "palre_recommendation_candidates_run_idx" ON "public"."palre_recommendation_candidates" USING "btree" ("org_id", "recommendation_run_id", "candidate_position");
CREATE INDEX IF NOT EXISTS "palre_recommendation_runs_review_idx" ON "public"."palre_recommendation_runs" USING "btree" ("org_id", "status", "created_at" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "prescriptions_org_id_id_uq" ON "public"."prescriptions" USING "btree" ("org_id", "id");
CREATE INDEX IF NOT EXISTS "sales_patient_customer_idx" ON "public"."sales" USING "btree" ("patient_customer_id");

-- sequences ───────────────────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS "public"."customer_number_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE SEQUENCE IF NOT EXISTS "public"."eye_examination_number_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE SEQUENCE IF NOT EXISTS "public"."household_number_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE SEQUENCE IF NOT EXISTS "public"."palre_recommendation_events_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE "public"."palre_recommendation_events_id_seq" OWNED BY "public"."palre_recommendation_events"."id";
CREATE SEQUENCE IF NOT EXISTS "public"."prescription_number_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE SEQUENCE IF NOT EXISTS "public"."vision_number_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- views ───────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW "public"."palre_verified_lens_catalogue" WITH ("security_invoker"='true') AS
 SELECT "lp"."id",
    "lp"."org_id",
    "lp"."code",
    "lp"."name",
    "lp"."design",
    "lp"."segment",
    "lp"."base_price",
    "lp"."mrp",
    "lp"."tax_pct",
    "lp"."manufacturer_brand_id",
    "b"."name" AS "manufacturer_name",
    "lp"."manufacturer_sku",
    "lp"."manufacturer_design_code",
    "lp"."material_code",
    "lp"."catalog_version"
   FROM ("public"."lens_packages" "lp"
     JOIN "public"."brands" "b" ON ((("b"."id" = "lp"."manufacturer_brand_id") AND ("b"."org_id" = "lp"."org_id"))))
  WHERE (("lp"."status" = 'active'::"text") AND ("lp"."catalog_verification_status" = 'verified'::"text") AND ("b"."manufacturer_status" = 'verified'::"text") AND (EXISTS ( SELECT 1
           FROM "public"."lens_package_compatibility_rules" "cr"
          WHERE (("cr"."org_id" = "lp"."org_id") AND ("cr"."lens_package_id" = "lp"."id") AND ("cr"."verification_status" = 'verified'::"text") AND ("cr"."manufacturer_source_ref" IS NOT NULL) AND ("cr"."verified_at" IS NOT NULL) AND ("cr"."verified_by" IS NOT NULL) AND (("cr"."effective_from" IS NULL) OR ("cr"."effective_from" <= CURRENT_DATE)) AND (("cr"."effective_to" IS NULL) OR ("cr"."effective_to" >= CURRENT_DATE))))));

-- functions ───────────────────────────────────────────────────────────────────
-- CREATE OR REPLACE — idempotent
CREATE OR REPLACE FUNCTION "public"."approve_family_member_request"("p_request_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
declare
  v_org uuid := public.current_org();
  v_role text;
  v_req public.family_member_requests%rowtype;
  v_member public.customers%rowtype;
  v_phone text;
  v_match_count integer;
begin
  if auth.uid() is null or v_org is null then
    raise exception 'Authentication and active organisation are required';
  end if;

  select role_key into v_role
  from public.profiles
  where id = auth.uid() and is_approved = true and deactivated = false
    and org_id = v_org;

  if coalesce(v_role, '') not in ('owner','admin') then
    raise exception 'You are not authorised to approve family links';
  end if;

  select * into v_req
  from public.family_member_requests
  where id = p_request_id and org_id = v_org
  for update;

  if not found then raise exception 'Family request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'This request has already been reviewed'; end if;
  if not exists (select 1 from public.customers where id = v_req.customer_id and org_id = v_org) then
    raise exception 'The requesting customer is no longer valid in this organisation';
  end if;

  v_phone := regexp_replace(coalesce(v_req.member_phone,''), '[^0-9]', '', 'g');
  if length(v_phone) < 10 or length(v_phone) > 15 then
    raise exception 'The requested mobile number is invalid. Correct the request before approval.';
  end if;
  select count(*) into v_match_count
  from public.customers c
  where c.org_id = v_org
    and right(regexp_replace(coalesce(c.phone,''), '[^0-9]', '', 'g'), 10) = right(v_phone, 10)
    and lower(trim(c.full_name)) = lower(trim(v_req.member_name));

  if v_match_count = 0 then
    raise exception 'No existing customer matches both the name and phone number. Verify the details in Customers before approving.';
  elsif v_match_count > 1 then
    raise exception 'More than one customer matches these details. Resolve the duplicate records before approving.';
  end if;

  select * into v_member from public.customers c
  where c.org_id = v_org
    and right(regexp_replace(coalesce(c.phone,''), '[^0-9]', '', 'g'), 10) = right(v_phone, 10)
    and lower(trim(c.full_name)) = lower(trim(v_req.member_name))
  limit 1;

  if v_member.id = v_req.customer_id then
    raise exception 'A customer cannot be linked as their own family member';
  end if;

  insert into public.family_members(org_id, primary_customer_id, member_customer_id, relationship, member_label, is_active)
  values (v_org, v_req.customer_id, v_member.id, v_req.relationship, v_member.full_name, true)
  on conflict (primary_customer_id, member_customer_id)
  do update set relationship = excluded.relationship, member_label = excluded.member_label, is_active = true;

  update public.family_member_requests
  set status = 'approved', reviewed_at = now(), reviewed_by = auth.uid()
  where id = v_req.id;

  return jsonb_build_object(
    'request_id', v_req.id,
    'primary_customer_id', v_req.customer_id,
    'member_customer_id', v_member.id,
    'member_name', v_member.full_name,
    'vision_id', v_member.vision_id
  );
end
$$;
CREATE OR REPLACE FUNCTION "public"."approve_family_member_request"("p_request_id" "uuid", "p_member_customer_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare v_request public.family_member_requests%rowtype; v_member public.customers%rowtype;
begin
  if public.current_org() is null or not public.is_admin() then
    raise exception 'Only an organisation administrator can approve family links';
  end if;
  select * into v_request from public.family_member_requests
    where id = p_request_id and org_id = public.current_org() for update;
  if not found or v_request.status <> 'pending' then
    raise exception 'Pending family request not found';
  end if;
  select * into v_member from public.customers
    where id = p_member_customer_id and org_id = public.current_org();
  if not found then raise exception 'Customer record not found in this organisation'; end if;
  if regexp_replace(coalesce(v_member.phone,''), '[^0-9]', '', 'g')
     <> regexp_replace(v_request.member_phone, '[^0-9]', '', 'g') then
    raise exception 'The customer mobile number does not match the request';
  end if;
  if v_request.customer_id = v_member.id then raise exception 'A customer cannot be linked to themselves'; end if;
  insert into public.family_members(org_id,primary_customer_id,member_customer_id,relationship,member_label,is_active)
  values (v_request.org_id,v_request.customer_id,v_member.id,v_request.relationship,v_member.full_name,true)
  on conflict (primary_customer_id,member_customer_id)
  do update set relationship=excluded.relationship,member_label=excluded.member_label,is_active=true;
  update public.family_member_requests set status='approved',reviewed_at=now(),reviewed_by=auth.uid()
  where id=v_request.id;
end $$;
CREATE OR REPLACE FUNCTION "public"."current_portal_customer_id"() RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
  select c.id from public.customers c where c.auth_user_id = auth.uid() limit 1
$$;
CREATE OR REPLACE FUNCTION "public"."palre_guard_verified_catalogue_evidence"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  if tg_op = 'DELETE' then
    if old.verification_status = 'verified' then
      raise exception 'Verified PALRE evidence cannot be deleted; supersede it and create a new version';
    end if;
    return old;
  end if;

  if old.verification_status = 'verified' then
    if new.verification_status <> 'superseded'
       or (to_jsonb(new) - 'verification_status' - 'created_at')
          <> (to_jsonb(old) - 'verification_status' - 'created_at') then
      raise exception 'Verified PALRE evidence is immutable; create a new version';
    end if;
  end if;
  return new;
end
$$;
CREATE OR REPLACE FUNCTION "public"."palre_guard_verified_option_combination"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare v_status text;
begin
  if tg_table_name = 'lens_package_option_combinations' then
    if tg_op = 'DELETE' and old.verification_status = 'verified' then
      raise exception 'Verified option combinations cannot be deleted; supersede them';
    end if;
    if tg_op = 'UPDATE' and old.verification_status = 'verified'
       and (new.verification_status <> 'superseded'
         or (to_jsonb(new) - 'verification_status' - 'created_at')
            <> (to_jsonb(old) - 'verification_status' - 'created_at')) then
      raise exception 'Verified option combinations are immutable; create a new combination';
    end if;
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  select verification_status into v_status
  from public.lens_package_option_combinations
  where org_id = old.org_id and id = old.combination_id;
  if v_status = 'verified' then
    raise exception 'Items in a verified option combination are immutable';
  end if;
  if tg_op = 'UPDATE' then
    select verification_status into v_status
    from public.lens_package_option_combinations
    where org_id = new.org_id and id = new.combination_id;
    if v_status = 'verified' then
      raise exception 'Items cannot be moved into a verified option combination';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;
CREATE OR REPLACE FUNCTION "public"."palre_recommendation_event_no_mutation"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$ begin raise exception 'PALRE recommendation events are append-only'; end $$;
CREATE OR REPLACE FUNCTION "public"."palre_validate_compatibility_design_family"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare v_design text;
begin
  select design into v_design from public.lens_packages
  where id=new.lens_package_id and org_id=new.org_id;
  if not found then raise exception 'Lens package does not exist in this organisation'; end if;
  if (v_design='single_vision' and new.design_family<>'SV')
     or (v_design='bifocal' and new.design_family<>'BF')
     or (v_design='progressive' and new.design_family<>'PROG')
     or (v_design='occupational' and new.design_family<>'OCC')
     or v_design not in ('single_vision','bifocal','progressive','occupational') then
    raise exception 'Compatibility rule design family does not match lens package design';
  end if;
  return new;
end $$;
CREATE OR REPLACE FUNCTION "public"."palre_validate_option_combination"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_package_id uuid;
  v_option_package_id uuid;
  v_status text;
  v_combo_status text;
  v_count integer;
begin
  if tg_table_name = 'lens_package_option_combinations' then
    if new.verification_status = 'verified' then
      select count(*) into v_count
      from public.lens_package_option_combination_items i
      where i.org_id = new.org_id and i.combination_id = new.id;
      if v_count < 2 then
        raise exception 'A verified option combination must contain at least two verified package options';
      end if;
    end if;
    return new;
  end if;

  select lens_package_id, verification_status
    into v_option_package_id, v_status
  from public.lens_package_option_eligibility
  where org_id = new.org_id and id = new.package_option_eligibility_id;

  select lens_package_id, verification_status
    into v_package_id, v_combo_status
  from public.lens_package_option_combinations
  where org_id = new.org_id and id = new.combination_id;

  if v_combo_status = 'verified' then
    raise exception 'Items in a verified option combination are immutable';
  end if;
  if v_package_id is null or v_option_package_id is null
     or v_package_id <> v_option_package_id
     or v_status <> 'verified' then
    raise exception 'Combination items must reference verified options belonging to the same package and organisation';
  end if;
  return new;
end
$$;
CREATE OR REPLACE FUNCTION "public"."portal_family_members"() RETURNS TABLE("id" "uuid", "full_name" "text", "vision_id" "text", "relationship" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
  with me as (
    select c.id from public.customers c where c.auth_user_id = auth.uid() limit 1
  )
  select c.id, c.full_name, c.vision_id, 'You'::text as relationship
  from public.customers c join me on me.id = c.id
  union all
  select member.id, member.full_name, member.vision_id, fm.relationship
  from public.family_members fm
  join me on me.id = fm.primary_customer_id
  join public.customers member on member.id = fm.member_customer_id
  where fm.is_active = true
$$;
CREATE OR REPLACE FUNCTION "public"."portal_notify_appointment"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare v_title text; v_body text; v_key text;
begin
  if tg_op = 'UPDATE' then
    if old.status is not distinct from new.status then return new; end if;
  end if;
  v_title := case when tg_op = 'INSERT' then 'Eye test appointment requested'
                  else 'Eye test appointment updated' end;
  v_body := to_char(new.appt_date, 'DD Mon YYYY') || ' at ' ||
            to_char(new.appt_time, 'HH12:MI AM') || ' · ' || replace(new.status, '_', ' ');
  v_key := 'appointment:' || new.id::text || ':' || new.status;
  insert into public.customer_notifications(org_id, customer_id, notification_type, title, body, href, source_key)
  values (new.org_id, new.customer_id, 'appointment', v_title, v_body, '/my/appointments', v_key)
  on conflict (customer_id, source_key) do nothing;
  return new;
end $$;
CREATE OR REPLACE FUNCTION "public"."portal_notify_loyalty"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  insert into public.customer_notifications(org_id, customer_id, notification_type, title, body, href, source_key)
  values (new.org_id, new.customer_id, 'loyalty',
    case when new.delta > 0 then '+' || new.delta::text || ' loyalty points earned'
         else abs(new.delta)::text || ' loyalty points redeemed' end,
    replace(new.reason, '_', ' '), '/my/loyalty', 'loyalty:' || new.id::text)
  on conflict (customer_id, source_key) do nothing;
  return new;
end $$;
CREATE OR REPLACE FUNCTION "public"."portal_notify_order"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare v_title text; v_body text; v_key text;
begin
  if new.kind <> 'order' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.status is not distinct from new.status then return new; end if;
  end if;
  if tg_op = 'INSERT' then
    v_title := 'Order #' || coalesce(new.code, '');
    v_body := case new.status
      when 'ready' then 'Your order is ready for pickup.'
      when 'delivered' then 'Your order has been delivered.'
      when 'cancelled' then 'Your order was cancelled.'
      else 'Your order has been placed successfully.' end;
    v_key := 'order:' || new.id::text || ':created';
  else
    v_title := 'Order #' || coalesce(new.code, '') || ' updated';
    v_body := case new.status
      when 'processing' then 'Your order is being prepared.'
      when 'lab_pending' then 'Your lenses are at the lab.'
      when 'in_workshop' then 'Your order is in the workshop.'
      when 'qc' then 'Your order is in quality check.'
      when 'ready' then 'Your order is ready for pickup.'
      when 'delivered' then 'Your order has been delivered.'
      when 'cancelled' then 'Your order was cancelled.'
      else 'Your order status is now ' || replace(new.status, '_', ' ') || '.' end;
    v_key := 'order:' || new.id::text || ':status:' || new.status;
  end if;
  insert into public.customer_notifications(org_id, customer_id, notification_type, title, body, href, source_key)
  values (new.org_id, new.customer_id, 'order', v_title, v_body, '/my/orders/' || new.id::text, v_key)
  on conflict (customer_id, source_key) do nothing;
  return new;
end $$;
CREATE OR REPLACE FUNCTION "public"."portal_notify_prescription"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  insert into public.customer_notifications(org_id, customer_id, notification_type, title, body, href, source_key)
  values (new.org_id, new.customer_id, 'prescription',
    'Prescription added',
    'Your prescription ' || coalesce(new.rx_code, '') || ' is now available in your Vision ID.',
    '/my/prescriptions', 'prescription:' || new.id::text)
  on conflict (customer_id, source_key) do nothing;
  return new;
end $$;
CREATE OR REPLACE FUNCTION "public"."record_palre_compatibility_evaluation"("p_prescription_id" "uuid", "p_design_family" "text", "p_result_status" "text", "p_preferred_index" numeric, "p_measurements" "jsonb", "p_candidates" "jsonb") RETURNS "uuid"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_org_id uuid := public.current_org(); v_user_id uuid := auth.uid();
  v_run_id uuid; v_candidate jsonb; v_position integer:=0;
  v_eligible boolean; v_match_type text;
begin
  if v_org_id is null or v_user_id is null then raise exception 'Authenticated organisation context is required'; end if;
  if p_design_family not in ('SV','BF','PROG','OCC')
     or p_result_status not in ('exact_match','nearest_eligible_match','no_eligible_match')
     or jsonb_typeof(coalesce(p_candidates,'[]'::jsonb))<>'array'
     or jsonb_typeof(coalesce(p_measurements,'{}'::jsonb))<>'object'
     or jsonb_array_length(coalesce(p_candidates,'[]'::jsonb))>250 then
    raise exception 'Invalid PALRE evaluation payload';
  end if;
  if not exists(select 1 from public.profiles p where p.id=v_user_id and p.org_id=v_org_id
    and p.is_approved=true and p.deactivated=false and p.role_key='optometrist') then
    raise exception 'Only an approved optometrist can record PALRE evaluations';
  end if;
  if not exists(select 1 from public.prescriptions rx where rx.id=p_prescription_id
    and rx.org_id=v_org_id and rx.status='active') then
    raise exception 'Active prescription does not belong to current organisation';
  end if;
  insert into public.lens_compatibility_evaluation_runs(org_id,prescription_id,design_family,result_status,preferred_index,measurements,evaluated_by)
  values(v_org_id,p_prescription_id,p_design_family,p_result_status,p_preferred_index,coalesce(p_measurements,'{}'::jsonb),v_user_id)
  returning id into v_run_id;
  for v_candidate in select value from jsonb_array_elements(coalesce(p_candidates,'[]'::jsonb)) with ordinality x(value,ord) order by ord loop
    v_position:=v_position+1;
    v_eligible:=coalesce((v_candidate->>'eligible')::boolean,false);
    v_match_type:=case when v_eligible then coalesce(v_candidate->>'match_type','nearest_eligible') else 'ineligible' end;
    insert into public.lens_compatibility_evaluation_candidates(
      org_id,evaluation_run_id,lens_package_id,manufacturer_sku_snapshot,candidate_position,eligible,match_type,
      matched_rule_id,matched_option_combination_id,preference_score,od_result,os_result,reason_details
    ) values(v_org_id,v_run_id,(v_candidate->>'package_id')::uuid,nullif(v_candidate->>'manufacturer_sku',''),
      v_position,v_eligible,v_match_type,nullif(v_candidate->>'matched_rule_id','')::uuid,
      nullif(v_candidate->>'matched_option_combination_id','')::uuid,nullif(v_candidate->>'preference_score','')::numeric,
      coalesce(v_candidate->'od_result','{}'::jsonb),coalesce(v_candidate->'os_result','{}'::jsonb),coalesce(v_candidate->'reason_details','[]'::jsonb));
  end loop;
  if p_result_status='no_eligible_match' and exists(select 1 from public.lens_compatibility_evaluation_candidates where org_id=v_org_id and evaluation_run_id=v_run_id and eligible) then raise exception 'No-match run cannot contain eligible candidates'; end if;
  if p_result_status='exact_match' and not exists(select 1 from public.lens_compatibility_evaluation_candidates where org_id=v_org_id and evaluation_run_id=v_run_id and eligible and match_type='exact') then raise exception 'Exact-match run must contain an exact eligible candidate'; end if;
  if p_result_status='nearest_eligible_match' and (not exists(select 1 from public.lens_compatibility_evaluation_candidates where org_id=v_org_id and evaluation_run_id=v_run_id and eligible and match_type='nearest_eligible') or exists(select 1 from public.lens_compatibility_evaluation_candidates where org_id=v_org_id and evaluation_run_id=v_run_id and eligible and match_type='exact')) then raise exception 'Nearest-match run must contain eligible nearest candidates and no exact candidate'; end if;
  return v_run_id;
end $$;
CREATE OR REPLACE FUNCTION "public"."record_palre_recommendation_run"("p_prescription_id" "uuid", "p_compatibility_run_ids" "uuid"[], "p_status" "text", "p_snapshot" "jsonb", "p_candidates" "jsonb") RETURNS "uuid"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_org uuid:=public.current_org(); v_user uuid:=auth.uid(); v_run uuid;
  v_item jsonb; v_pos integer:=0; v_package uuid; v_match text;
begin
  if v_org is null or v_user is null then raise exception 'Authenticated organisation required'; end if;
  if p_status not in ('awaiting_optometrist_review','no_eligible_match')
     or jsonb_typeof(coalesce(p_snapshot,'{}'::jsonb))<>'object'
     or jsonb_typeof(coalesce(p_candidates,'[]'::jsonb))<>'array'
     or jsonb_array_length(coalesce(p_candidates,'[]'::jsonb))>250 then
    raise exception 'Invalid recommendation run payload';
  end if;
  if not exists(select 1 from public.profiles p where p.id=v_user and p.org_id=v_org
    and p.is_approved and not p.deactivated and p.role_key='optometrist') then
    raise exception 'Only approved optometrists can create recommendation runs';
  end if;
  if not exists(select 1 from public.prescriptions rx where rx.id=p_prescription_id and rx.org_id=v_org and rx.status='active') then
    raise exception 'Active prescription not found in current organisation';
  end if;
  if coalesce(array_length(p_compatibility_run_ids,1),0)=0 or exists(
    select 1 from unnest(p_compatibility_run_ids) x(id)
    where not exists(select 1 from public.lens_compatibility_evaluation_runs r
      where r.id=x.id and r.org_id=v_org and r.prescription_id=p_prescription_id)
  ) then raise exception 'Compatibility evaluation references are invalid'; end if;
  if p_status='no_eligible_match' and jsonb_array_length(coalesce(p_candidates,'[]'::jsonb))<>0 then
    raise exception 'No-match recommendation cannot contain candidates';
  end if;
  if p_status='awaiting_optometrist_review' and jsonb_array_length(coalesce(p_candidates,'[]'::jsonb))=0 then
    raise exception 'Review queue recommendation requires at least one eligible candidate';
  end if;
  insert into public.palre_recommendation_runs(org_id,prescription_id,status,compatibility_run_ids,recommendation_snapshot,created_by)
  values(v_org,p_prescription_id,p_status,coalesce(p_compatibility_run_ids,'{}'),coalesce(p_snapshot,'{}'::jsonb),v_user)
  returning id into v_run;
  for v_item in select value from jsonb_array_elements(coalesce(p_candidates,'[]'::jsonb)) with ordinality x(value,ord) order by ord loop
    v_pos:=v_pos+1; v_package:=(v_item->>'package_id')::uuid; v_match:=v_item->>'match_type';
    if v_match not in ('exact','nearest_eligible') then raise exception 'Recommendation candidate must be clinically eligible'; end if;
    if not exists(select 1 from public.lens_compatibility_evaluation_candidates c
      where c.org_id=v_org and c.lens_package_id=v_package and c.eligible
      and c.match_type=v_match and c.evaluation_run_id=any(p_compatibility_run_ids)
      and exists(select 1 from public.lens_compatibility_evaluation_runs r where r.org_id=v_org
        and r.id=c.evaluation_run_id and r.design_family=v_item->>'design_family')) then
      raise exception 'Candidate is not eligible in the referenced compatibility run';
    end if;
    insert into public.palre_recommendation_candidates(org_id,recommendation_run_id,lens_package_id,candidate_position,tier,match_type,candidate_snapshot)
    values(v_org,v_run,v_package,v_pos,nullif(v_item->>'tier',''),v_match,coalesce(v_item->'snapshot','{}'::jsonb));
  end loop;
  insert into public.palre_recommendation_events(org_id,recommendation_run_id,event_type,actor_id,event_payload)
  values(v_org,v_run,case when p_status='awaiting_optometrist_review' then 'recommendation_prepared_for_optometrist_review' else 'no_eligible_match' end,v_user,
    jsonb_build_object('candidate_count',v_pos,'compatibility_run_ids',p_compatibility_run_ids));
  return v_run;
end $$;
CREATE OR REPLACE FUNCTION "public"."reject_family_member_request"("p_request_id" "uuid", "p_reason" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'auth', 'pg_temp'
    AS $$
declare
  v_org uuid := public.current_org();
  v_role text;
begin
  if auth.uid() is null or v_org is null then raise exception 'Authentication required'; end if;
  select role_key into v_role from public.profiles
  where id = auth.uid() and is_approved = true and deactivated = false and org_id = v_org;
  if coalesce(v_role, '') not in ('owner','admin') then
    raise exception 'You are not authorised to reject family links';
  end if;
  update public.family_member_requests
  set status = 'rejected', reviewed_at = now(), reviewed_by = auth.uid(),
      notes = concat_ws(E'\n', nullif(notes,''), nullif(trim(p_reason),''))
  where id = p_request_id and org_id = v_org and status = 'pending';
  if not found then raise exception 'Pending family request not found'; end if;
end
$$;
CREATE OR REPLACE FUNCTION "public"."validate_family_member_org"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  if not exists (select 1 from public.customers c where c.id = new.primary_customer_id and c.org_id = new.org_id) then
    raise exception 'Primary customer must belong to the family organisation';
  end if;
  if not exists (select 1 from public.customers c where c.id = new.member_customer_id and c.org_id = new.org_id) then
    raise exception 'Family member must belong to the same organisation';
  end if;
  return new;
end $$;

-- triggers ────────────────────────────────────────────────────────────────────
-- CREATE OR REPLACE TRIGGER — idempotent
CREATE OR REPLACE TRIGGER "family_member_requests_audit" AFTER INSERT OR UPDATE ON "public"."family_member_requests" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"();
CREATE OR REPLACE TRIGGER "palre_compatibility_design_family" BEFORE INSERT OR UPDATE ON "public"."lens_package_compatibility_rules" FOR EACH ROW EXECUTE FUNCTION "public"."palre_validate_compatibility_design_family"();
CREATE OR REPLACE TRIGGER "palre_compatibility_immutable" BEFORE DELETE OR UPDATE ON "public"."lens_package_compatibility_rules" FOR EACH ROW EXECUTE FUNCTION "public"."palre_guard_verified_catalogue_evidence"();
CREATE OR REPLACE TRIGGER "palre_option_combination_item_immutable" BEFORE DELETE OR UPDATE ON "public"."lens_package_option_combination_items" FOR EACH ROW EXECUTE FUNCTION "public"."palre_guard_verified_option_combination"();
CREATE OR REPLACE TRIGGER "palre_option_combination_item_validate" BEFORE INSERT OR UPDATE ON "public"."lens_package_option_combination_items" FOR EACH ROW EXECUTE FUNCTION "public"."palre_validate_option_combination"();
CREATE OR REPLACE TRIGGER "palre_option_combination_parent_immutable" BEFORE DELETE OR UPDATE ON "public"."lens_package_option_combinations" FOR EACH ROW EXECUTE FUNCTION "public"."palre_guard_verified_option_combination"();
CREATE OR REPLACE TRIGGER "palre_option_combination_parent_validate" BEFORE INSERT OR UPDATE ON "public"."lens_package_option_combinations" FOR EACH ROW EXECUTE FUNCTION "public"."palre_validate_option_combination"();
CREATE OR REPLACE TRIGGER "palre_option_eligibility_immutable" BEFORE DELETE OR UPDATE ON "public"."lens_package_option_eligibility" FOR EACH ROW EXECUTE FUNCTION "public"."palre_guard_verified_catalogue_evidence"();
CREATE OR REPLACE TRIGGER "palre_recommendation_events_immutable" BEFORE DELETE OR UPDATE ON "public"."palre_recommendation_events" FOR EACH ROW EXECUTE FUNCTION "public"."palre_recommendation_event_no_mutation"();
CREATE OR REPLACE TRIGGER "portal_appointment_created" AFTER INSERT ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."portal_notify_appointment"();
CREATE OR REPLACE TRIGGER "portal_appointment_status" AFTER UPDATE OF "status" ON "public"."appointments" FOR EACH ROW EXECUTE FUNCTION "public"."portal_notify_appointment"();
CREATE OR REPLACE TRIGGER "portal_loyalty_event" AFTER INSERT ON "public"."loyalty_ledger" FOR EACH ROW EXECUTE FUNCTION "public"."portal_notify_loyalty"();
CREATE OR REPLACE TRIGGER "portal_order_created" AFTER INSERT ON "public"."sales" FOR EACH ROW EXECUTE FUNCTION "public"."portal_notify_order"();
CREATE OR REPLACE TRIGGER "portal_order_status" AFTER UPDATE OF "status" ON "public"."sales" FOR EACH ROW EXECUTE FUNCTION "public"."portal_notify_order"();
CREATE OR REPLACE TRIGGER "portal_prescription_event" AFTER INSERT ON "public"."prescriptions" FOR EACH ROW EXECUTE FUNCTION "public"."portal_notify_prescription"();

-- policies ────────────────────────────────────────────────────────────────────
-- DROP POLICY IF EXISTS + CREATE — idempotent
drop policy if exists "appointments_customer_read" on "public"."appointments";
CREATE POLICY "appointments_customer_read" ON "public"."appointments" FOR SELECT TO "authenticated" USING (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)));
drop policy if exists "cart_own" on "public"."cart_items";
CREATE POLICY "cart_own" ON "public"."cart_items" TO "authenticated" USING (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1))) WITH CHECK (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)));
drop policy if exists "customer_notification_preferences_own" on "public"."customer_notification_preferences";
CREATE POLICY "customer_notification_preferences_own" ON "public"."customer_notification_preferences" TO "authenticated" USING (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1))) WITH CHECK (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)));
drop policy if exists "customer_notifications_read_own" on "public"."customer_notifications";
CREATE POLICY "customer_notifications_read_own" ON "public"."customer_notifications" FOR SELECT TO "authenticated" USING (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)));
drop policy if exists "customer_notifications_update_own" on "public"."customer_notifications";
CREATE POLICY "customer_notifications_update_own" ON "public"."customer_notifications" FOR UPDATE TO "authenticated" USING (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1))) WITH CHECK (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)));
drop policy if exists "family_member_requests_customer_insert" on "public"."family_member_requests";
CREATE POLICY "family_member_requests_customer_insert" ON "public"."family_member_requests" FOR INSERT TO "authenticated" WITH CHECK ((("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)) AND ("org_id" = ( SELECT "customers"."org_id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)) AND ("status" = 'pending'::"text")));
drop policy if exists "family_member_requests_customer_read" on "public"."family_member_requests";
CREATE POLICY "family_member_requests_customer_read" ON "public"."family_member_requests" FOR SELECT TO "authenticated" USING (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)));
drop policy if exists "family_member_requests_staff_read" on "public"."family_member_requests";
CREATE POLICY "family_member_requests_staff_read" ON "public"."family_member_requests" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_org"()));
drop policy if exists "family_member_requests_staff_update" on "public"."family_member_requests";
CREATE POLICY "family_member_requests_staff_update" ON "public"."family_member_requests" FOR UPDATE TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND "public"."is_admin"())) WITH CHECK ((("org_id" = "public"."current_org"()) AND "public"."is_admin"()));
drop policy if exists "lens_package_compatibility_rules_i" on "public"."lens_package_compatibility_rules";
CREATE POLICY "lens_package_compatibility_rules_i" ON "public"."lens_package_compatibility_rules" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_compatibility_rules"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "lens_package_compatibility_rules_s" on "public"."lens_package_compatibility_rules";
CREATE POLICY "lens_package_compatibility_rules_s" ON "public"."lens_package_compatibility_rules" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_org"()));
drop policy if exists "lens_package_compatibility_rules_u" on "public"."lens_package_compatibility_rules";
CREATE POLICY "lens_package_compatibility_rules_u" ON "public"."lens_package_compatibility_rules" FOR UPDATE TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_compatibility_rules"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"]))))))) WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_compatibility_rules"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "lens_package_option_eligibility_i" on "public"."lens_package_option_eligibility";
CREATE POLICY "lens_package_option_eligibility_i" ON "public"."lens_package_option_eligibility" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_eligibility"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "lens_package_option_eligibility_s" on "public"."lens_package_option_eligibility";
CREATE POLICY "lens_package_option_eligibility_s" ON "public"."lens_package_option_eligibility" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_org"()));
drop policy if exists "lens_package_option_eligibility_u" on "public"."lens_package_option_eligibility";
CREATE POLICY "lens_package_option_eligibility_u" ON "public"."lens_package_option_eligibility" FOR UPDATE TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_eligibility"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"]))))))) WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_eligibility"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "loyalty_customer_read" on "public"."loyalty_ledger";
CREATE POLICY "loyalty_customer_read" ON "public"."loyalty_ledger" FOR SELECT TO "authenticated" USING (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)));
drop policy if exists "palre_evaluation_candidates_i" on "public"."lens_compatibility_evaluation_candidates";
CREATE POLICY "palre_evaluation_candidates_i" ON "public"."lens_compatibility_evaluation_candidates" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_compatibility_evaluation_candidates"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = 'optometrist'::"text"))))));
drop policy if exists "palre_evaluation_candidates_s" on "public"."lens_compatibility_evaluation_candidates";
CREATE POLICY "palre_evaluation_candidates_s" ON "public"."lens_compatibility_evaluation_candidates" FOR SELECT TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_compatibility_evaluation_candidates"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['optometrist'::"text", 'owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_evaluation_runs_i" on "public"."lens_compatibility_evaluation_runs";
CREATE POLICY "palre_evaluation_runs_i" ON "public"."lens_compatibility_evaluation_runs" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND ("evaluated_by" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_compatibility_evaluation_runs"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = 'optometrist'::"text"))))));
drop policy if exists "palre_evaluation_runs_s" on "public"."lens_compatibility_evaluation_runs";
CREATE POLICY "palre_evaluation_runs_s" ON "public"."lens_compatibility_evaluation_runs" FOR SELECT TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_compatibility_evaluation_runs"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['optometrist'::"text", 'owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_fulfilment_snapshots_i" on "public"."palre_fulfilment_snapshots";
CREATE POLICY "palre_fulfilment_snapshots_i" ON "public"."palre_fulfilment_snapshots" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "palre_fulfilment_snapshots"."org_id") AND "p"."is_approved" AND (NOT "p"."deactivated") AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text", 'inventory_manager'::"text", 'lab_technician'::"text"])))))));
drop policy if exists "palre_fulfilment_snapshots_s" on "public"."palre_fulfilment_snapshots";
CREATE POLICY "palre_fulfilment_snapshots_s" ON "public"."palre_fulfilment_snapshots" FOR SELECT TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "palre_fulfilment_snapshots"."org_id") AND "p"."is_approved" AND (NOT "p"."deactivated") AND ("p"."role_key" = ANY (ARRAY['optometrist'::"text", 'owner'::"text", 'admin'::"text", 'inventory_manager'::"text", 'lab_technician'::"text"])))))));
drop policy if exists "palre_option_combination_items_d" on "public"."lens_package_option_combination_items";
CREATE POLICY "palre_option_combination_items_d" ON "public"."lens_package_option_combination_items" FOR DELETE TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_combination_items"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_option_combination_items_i" on "public"."lens_package_option_combination_items";
CREATE POLICY "palre_option_combination_items_i" ON "public"."lens_package_option_combination_items" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_combination_items"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_option_combination_items_s" on "public"."lens_package_option_combination_items";
CREATE POLICY "palre_option_combination_items_s" ON "public"."lens_package_option_combination_items" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_org"()));
drop policy if exists "palre_option_combination_items_u" on "public"."lens_package_option_combination_items";
CREATE POLICY "palre_option_combination_items_u" ON "public"."lens_package_option_combination_items" FOR UPDATE TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_combination_items"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"]))))))) WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_combination_items"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_option_combinations_d" on "public"."lens_package_option_combinations";
CREATE POLICY "palre_option_combinations_d" ON "public"."lens_package_option_combinations" FOR DELETE TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_combinations"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_option_combinations_i" on "public"."lens_package_option_combinations";
CREATE POLICY "palre_option_combinations_i" ON "public"."lens_package_option_combinations" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_combinations"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_option_combinations_s" on "public"."lens_package_option_combinations";
CREATE POLICY "palre_option_combinations_s" ON "public"."lens_package_option_combinations" FOR SELECT TO "authenticated" USING (("org_id" = "public"."current_org"()));
drop policy if exists "palre_option_combinations_u" on "public"."lens_package_option_combinations";
CREATE POLICY "palre_option_combinations_u" ON "public"."lens_package_option_combinations" FOR UPDATE TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_combinations"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"]))))))) WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "lens_package_option_combinations"."org_id") AND ("p"."is_approved" = true) AND ("p"."deactivated" = false) AND ("p"."role_key" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_recommendation_candidates_i" on "public"."palre_recommendation_candidates";
CREATE POLICY "palre_recommendation_candidates_i" ON "public"."palre_recommendation_candidates" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "palre_recommendation_candidates"."org_id") AND "p"."is_approved" AND (NOT "p"."deactivated") AND ("p"."role_key" = 'optometrist'::"text"))))));
drop policy if exists "palre_recommendation_candidates_s" on "public"."palre_recommendation_candidates";
CREATE POLICY "palre_recommendation_candidates_s" ON "public"."palre_recommendation_candidates" FOR SELECT TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "palre_recommendation_candidates"."org_id") AND "p"."is_approved" AND (NOT "p"."deactivated") AND ("p"."role_key" = ANY (ARRAY['optometrist'::"text", 'owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_recommendation_events_i" on "public"."palre_recommendation_events";
CREATE POLICY "palre_recommendation_events_i" ON "public"."palre_recommendation_events" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND ("actor_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "palre_recommendation_events"."org_id") AND "p"."is_approved" AND (NOT "p"."deactivated") AND ("p"."role_key" = 'optometrist'::"text"))))));
drop policy if exists "palre_recommendation_events_s" on "public"."palre_recommendation_events";
CREATE POLICY "palre_recommendation_events_s" ON "public"."palre_recommendation_events" FOR SELECT TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "palre_recommendation_events"."org_id") AND "p"."is_approved" AND (NOT "p"."deactivated") AND ("p"."role_key" = ANY (ARRAY['optometrist'::"text", 'owner'::"text", 'admin'::"text"])))))));
drop policy if exists "palre_recommendation_runs_i" on "public"."palre_recommendation_runs";
CREATE POLICY "palre_recommendation_runs_i" ON "public"."palre_recommendation_runs" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = "public"."current_org"()) AND ("created_by" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "palre_recommendation_runs"."org_id") AND "p"."is_approved" AND (NOT "p"."deactivated") AND ("p"."role_key" = 'optometrist'::"text"))))));
drop policy if exists "palre_recommendation_runs_s" on "public"."palre_recommendation_runs";
CREATE POLICY "palre_recommendation_runs_s" ON "public"."palre_recommendation_runs" FOR SELECT TO "authenticated" USING ((("org_id" = "public"."current_org"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND ("p"."org_id" = "palre_recommendation_runs"."org_id") AND "p"."is_approved" AND (NOT "p"."deactivated") AND ("p"."role_key" = ANY (ARRAY['optometrist'::"text", 'owner'::"text", 'admin'::"text"])))))));
drop policy if exists "payments_customer_read" on "public"."payments";
CREATE POLICY "payments_customer_read" ON "public"."payments" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."sales" "s"
  WHERE (("s"."id" = "payments"."sale_id") AND ("s"."customer_id" = ( SELECT "customers"."id"
           FROM "public"."customers"
          WHERE ("customers"."auth_user_id" = "auth"."uid"())
         LIMIT 1))))));
drop policy if exists "prescriptions_customer_read" on "public"."prescriptions";
CREATE POLICY "prescriptions_customer_read" ON "public"."prescriptions" FOR SELECT TO "authenticated" USING ((("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)) OR (EXISTS ( SELECT 1
   FROM "public"."family_members" "fm"
  WHERE (("fm"."primary_customer_id" = ( SELECT "customers"."id"
           FROM "public"."customers"
          WHERE ("customers"."auth_user_id" = "auth"."uid"())
         LIMIT 1)) AND ("fm"."member_customer_id" = "prescriptions"."customer_id") AND ("fm"."is_active" = true))))));
drop policy if exists "sale_lines_customer_read" on "public"."sale_lines";
CREATE POLICY "sale_lines_customer_read" ON "public"."sale_lines" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."sales" "s"
  WHERE (("s"."id" = "sale_lines"."sale_id") AND ("s"."customer_id" = ( SELECT "customers"."id"
           FROM "public"."customers"
          WHERE ("customers"."auth_user_id" = "auth"."uid"())
         LIMIT 1))))));
drop policy if exists "sales_customer_read" on "public"."sales";
CREATE POLICY "sales_customer_read" ON "public"."sales" FOR SELECT TO "authenticated" USING (("customer_id" = ( SELECT "customers"."id"
   FROM "public"."customers"
  WHERE ("customers"."auth_user_id" = "auth"."uid"())
 LIMIT 1)));

-- grants ──────────────────────────────────────────────────────────────────────;
-- GRANT/REVOKE are idempotent
GRANT ALL ON TABLE "public"."customer_notification_preferences" TO "anon";
GRANT ALL ON TABLE "public"."customer_notification_preferences" TO "authenticated";
GRANT ALL ON TABLE "public"."customer_notification_preferences" TO "service_role";
GRANT ALL ON TABLE "public"."customer_notifications" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE ON TABLE "public"."customer_notifications" TO "authenticated";
GRANT ALL ON TABLE "public"."customer_notifications" TO "service_role";
GRANT UPDATE("read_at") ON TABLE "public"."customer_notifications" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."customer_number_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."customer_number_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."customer_number_seq" TO "service_role";
GRANT ALL ON SEQUENCE "public"."eye_examination_number_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."eye_examination_number_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."eye_examination_number_seq" TO "service_role";
GRANT ALL ON TABLE "public"."family_member_requests" TO "anon";
GRANT ALL ON TABLE "public"."family_member_requests" TO "authenticated";
GRANT ALL ON TABLE "public"."family_member_requests" TO "service_role";
GRANT ALL ON SEQUENCE "public"."household_number_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."household_number_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."household_number_seq" TO "service_role";
GRANT ALL ON TABLE "public"."lens_compatibility_evaluation_candidates" TO "anon";
GRANT ALL ON TABLE "public"."lens_compatibility_evaluation_candidates" TO "authenticated";
GRANT ALL ON TABLE "public"."lens_compatibility_evaluation_candidates" TO "service_role";
GRANT ALL ON TABLE "public"."lens_compatibility_evaluation_runs" TO "anon";
GRANT ALL ON TABLE "public"."lens_compatibility_evaluation_runs" TO "authenticated";
GRANT ALL ON TABLE "public"."lens_compatibility_evaluation_runs" TO "service_role";
GRANT ALL ON TABLE "public"."lens_package_compatibility_rules" TO "anon";
GRANT ALL ON TABLE "public"."lens_package_compatibility_rules" TO "authenticated";
GRANT ALL ON TABLE "public"."lens_package_compatibility_rules" TO "service_role";
GRANT ALL ON TABLE "public"."lens_package_option_combination_items" TO "anon";
GRANT ALL ON TABLE "public"."lens_package_option_combination_items" TO "authenticated";
GRANT ALL ON TABLE "public"."lens_package_option_combination_items" TO "service_role";
GRANT ALL ON TABLE "public"."lens_package_option_combinations" TO "anon";
GRANT ALL ON TABLE "public"."lens_package_option_combinations" TO "authenticated";
GRANT ALL ON TABLE "public"."lens_package_option_combinations" TO "service_role";
GRANT ALL ON TABLE "public"."lens_package_option_eligibility" TO "anon";
GRANT ALL ON TABLE "public"."lens_package_option_eligibility" TO "authenticated";
GRANT ALL ON TABLE "public"."lens_package_option_eligibility" TO "service_role";
GRANT ALL ON TABLE "public"."palre_fulfilment_snapshots" TO "anon";
GRANT ALL ON TABLE "public"."palre_fulfilment_snapshots" TO "authenticated";
GRANT ALL ON TABLE "public"."palre_fulfilment_snapshots" TO "service_role";
GRANT ALL ON TABLE "public"."palre_recommendation_candidates" TO "anon";
GRANT ALL ON TABLE "public"."palre_recommendation_candidates" TO "authenticated";
GRANT ALL ON TABLE "public"."palre_recommendation_candidates" TO "service_role";
GRANT ALL ON TABLE "public"."palre_recommendation_events" TO "anon";
GRANT ALL ON TABLE "public"."palre_recommendation_events" TO "authenticated";
GRANT ALL ON TABLE "public"."palre_recommendation_events" TO "service_role";
GRANT ALL ON SEQUENCE "public"."palre_recommendation_events_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."palre_recommendation_events_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."palre_recommendation_events_id_seq" TO "service_role";
GRANT ALL ON TABLE "public"."palre_recommendation_runs" TO "anon";
GRANT ALL ON TABLE "public"."palre_recommendation_runs" TO "authenticated";
GRANT ALL ON TABLE "public"."palre_recommendation_runs" TO "service_role";
GRANT ALL ON TABLE "public"."palre_verified_lens_catalogue" TO "authenticated";
GRANT ALL ON TABLE "public"."palre_verified_lens_catalogue" TO "service_role";
GRANT ALL ON SEQUENCE "public"."prescription_number_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."prescription_number_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."prescription_number_seq" TO "service_role";
GRANT ALL ON SEQUENCE "public"."vision_number_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."vision_number_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."vision_number_seq" TO "service_role";

-- end of migration

-- >>> 20261219000000_site_pages_defaults.sql
-- Seed the starter website pages for EVERY organisation (new ones too). Before this, only organisations that existed when
-- the pages migration ran had rows, so /about, /clinic, /lab, /faq … returned 404 for new companies.
-- Also: system pages cannot be deleted (hide them instead), slugs are validated, and custom pages are supported.
alter table site_pages add column if not exists is_system boolean not null default false;
alter table site_pages drop constraint if exists site_pages_slug_chk;
alter table site_pages add constraint site_pages_slug_chk check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$') not valid;

create or replace function public.seed_site_pages(p_org uuid) returns void
language plpgsql security definer set search_path = public as $fn$
begin
insert into site_pages (org_id, slug, kind, title, subtitle, body, show_in_nav, display_order)
select o.id, v.slug, v.kind, v.title, v.subtitle, v.body::jsonb, v.nav, v.ord from (select p_org as id) o, (values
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
select o.id, v.slug, 'config', v.title, v.subtitle, '{}'::jsonb, v.ord from (select p_org as id) o, (values
 ('hero-eyeglasses','Eyeglasses','Prescription frames for every face and lifestyle',20),
 ('hero-sunglasses','Sunglasses','Style meets protection – regular & prescription sunglasses',21),
 ('hero-contact-lenses','Contact Lenses','Daily, monthly and coloured lenses from leading brands',22),
 ('hero-computer-glasses','Computer & Blue Light Glasses','Protect your eyes from digital strain',23),
 ('hero-lenses','Lens & Coatings','Choose the right index, design and coating',24)
) as v(slug,title,subtitle,ord) on conflict (org_id, slug) do nothing;

-- Policy / FAQ pages (seeded from the previous hard-coded content; edit in Website Studio).
insert into site_pages (org_id, slug, kind, title, subtitle, body, show_in_nav, display_order)
select o.id, v.slug, 'page', v.title, v.subtitle, v.body::jsonb, false, v.ord from (select p_org as id) o, (values
  ('privacy', 'Privacy Policy', 'How we collect, use and protect your data', $j${"sections":[{"heading":"Information We Collect","body":"When you use the Power Eyes Opticals website or visit our stores, we collect information you provide directly: your name, phone number and email address when you create an account or place an order; your eye prescription (SPH, CYL, Axis, ADD, PD) when you upload a prescription or book a lens order; your delivery address when you choose home delivery; your payment method details, which are processed securely by Razorpay and never stored on our servers; and any messages you send us via our contact form or WhatsApp.\n\nWe also collect information automatically: pages visited, time spent on each page, browser type and device type through standard web analytics."},{"heading":"How We Use Your Information","body":"We use your information to process and fulfil your orders, send order confirmations and status updates via WhatsApp and email, prepare your prescription lenses accurately and safely, communicate with you about appointments you book, send you information about offers and promotions if you have opted in, improve our website and services, and comply with legal obligations.\n\nYour prescription information is used only for fulfilling your lens order. It is shared with our lens laboratory partners only to the extent necessary to manufacture your lenses."},{"heading":"Eye Prescription Data","body":"Your eye prescription is sensitive health information. We treat it with the highest level of care. Your prescription is stored securely in our database and is accessible only to you through your Vision ID and to our trained optometrists and dispensing staff.\n\nWe do not sell, rent or share your prescription data with any third party for marketing purposes. Our lab partners receive only the prescription values necessary to manufacture your lenses and are contractually required to delete that data after production."},{"heading":"Sharing Your Information","body":"We share your information only in these limited circumstances: with Razorpay to process your payment; with our lens laboratory to manufacture your prescription lenses; with courier partners to deliver your order; with legal or regulatory authorities if required by law.\n\nWe do not sell your personal information to any third party."},{"heading":"Data Security","body":"We use industry-standard security measures including HTTPS encryption for all data transmission, secure database hosting via Supabase on AWS infrastructure, password hashing and secure session management, and regular security reviews.\n\nPayment card details are never stored on our servers — all payments are handled directly by Razorpay, which is PCI-DSS Level 1 certified."},{"heading":"Cookies","body":"Our website uses cookies for essential functions (keeping you logged in, remembering your cart) and analytics (understanding how visitors use our site via anonymous statistics). You can disable non-essential cookies in your browser settings without affecting core site functionality."},{"heading":"Your Rights","body":"You have the right to access the personal information we hold about you, correct any inaccurate information, request deletion of your account and associated data, opt out of marketing communications at any time, and download your prescription data.\n\nTo exercise any of these rights, email us at powereyes.chennai@gmail.com or contact us via WhatsApp on 9840496404."},{"heading":"Changes to This Policy","body":"We may update this privacy policy from time to time. We will notify registered customers of significant changes via email or WhatsApp. Continued use of our website after a change constitutes acceptance of the updated policy."}]}$j$, 30),
  ('terms', 'Terms of Service', 'The terms that apply when you use our website and stores', $j${"sections":[{"heading":"Acceptance of Terms","body":"By using the Power Eyes Opticals website (powereyes.in) or purchasing from our stores, you agree to these Terms of Service. If you do not agree, please do not use our website."},{"heading":"Products and Pricing","body":"All product prices are displayed in Indian Rupees (₹) and are inclusive of GST unless stated otherwise. Prices are subject to change without notice. In the event of a pricing error, we reserve the right to cancel the order and refund the amount paid. Product images are for illustration — actual colour and dimensions may vary slightly."},{"heading":"Prescription Accuracy","body":"You are responsible for providing an accurate, current prescription. Power Eyes Opticals will manufacture lenses based on the prescription you provide. We are not liable for vision problems resulting from an inaccurate prescription supplied by the customer. Prescriptions must be issued by a registered optometrist or ophthalmologist and must be valid (within 2 years for glasses, 1 year for contact lenses)."},{"heading":"Orders and Payment","body":"Placing an order constitutes an offer to purchase. We reserve the right to accept or decline any order. Full payment is required at the time of online order placement. For high-value or custom orders, we may require an advance payment confirmation before beginning production."},{"heading":"Delivery","body":"Delivery timelines are estimates, not guarantees. Power Eyes Opticals is not responsible for delays caused by courier partners, natural events or circumstances beyond our control. Risk of damage or loss passes to the customer upon delivery confirmation."},{"heading":"Returns and Exchanges","body":"Unworn frames may be returned within 7 days of purchase with original bill and packaging. Prescription lenses are custom-made and cannot be returned unless there is a manufacturing defect. If the lenses do not match the prescription you provided, we will remake them within 30 days at no charge. Hygiene products (contact lenses, nose pads) are non-returnable once opened."},{"heading":"Intellectual Property","body":"All content on this website including text, images, logos, and design is the property of Power Eyes Opticals. You may not reproduce, copy or distribute any content without prior written permission."},{"heading":"Limitation of Liability","body":"Power Eyes Opticals is not liable for any indirect, incidental or consequential damages arising from the use of our products or website. Our liability is limited to the value of the order in question. This does not affect your statutory rights under the Consumer Protection Act 2019."},{"heading":"Governing Law","body":"These terms are governed by the laws of India. Any disputes arising from these terms or your use of our website shall be subject to the exclusive jurisdiction of courts in Chennai, Tamil Nadu."}]}$j$, 31),
  ('returns', 'Returns & Exchange', 'Simple, hassle-free returns', $j${"sections":[{"icon":"✅","heading":"Frames — 7 Day Return","items":["Unworn and undamaged frames only","Original bill and packaging required","Return to any Power Eyes store in person","Full refund to original payment method within 5–7 business days","Exchange for a different frame of equal or higher value (pay difference)"]},{"icon":"🔭","heading":"Prescription Lenses — Not Returnable","items":["Prescription lenses are custom-made for your eyes and cannot be returned","If lenses do not match the prescription you provided, we will remake them free within 30 days","If there is a manufacturing defect (coating peeling, incorrect power), we replace at no charge","Power correction: if you return for a power change within 30 days and your Rx was issued by us, lenses are remade free"]},{"icon":"🔵","heading":"Contact Lenses — No Return Once Opened","items":["Sealed, unopened boxes may be exchanged within 7 days","Once the box is opened, contact lenses cannot be returned for hygiene reasons","Defective lenses (torn, damaged inside sealed pack) will be replaced"]},{"icon":"📦","heading":"Online Orders — Return Process","items":["Log in to My Account → My Orders → select order → Request Return (coming soon)","Or WhatsApp us on 9840496404 with your order number","We will arrange courier pickup from your address for orders above ₹2,000","For smaller orders, you can return to either store directly","Refund processed within 5–7 business days after we receive and inspect the item"]}]}$j$, 32),
  ('faq', 'Frequently Asked Questions', 'Quick answers about eye tests, frames, lenses and orders', $j${"faq":[{"title":"Eye Testing","items":[{"q":"Is the eye test free?","a":"Yes. A comprehensive eye test at both our Mogappair stores is completely free, with no obligation to purchase. We use digital auto-refractors for accurate results."},{"q":"How long does an eye test take?","a":"A standard comprehensive eye test takes 20–30 minutes. Contact lens fittings and children's tests may take slightly longer."},{"q":"How often should I get my eyes tested?","a":"Adults with no known issues: every 2 years. Children: annually. If you wear glasses or contact lenses, or have a family history of eye disease, annually is recommended."},{"q":"Can I bring my existing prescription from another clinic?","a":"Yes. We accept valid prescriptions from any registered ophthalmologist or optometrist. The prescription must be less than 2 years old for glasses and 1 year old for contact lenses."},{"q":"Do you test children's eyes?","a":"Yes. We offer specialist children's eye tests (below 16 years) free of charge. We recommend first eye test at age 3–4, then annually through school years."}]},{"title":"Ordering & Delivery","items":[{"q":"How long does it take to get my glasses ready?","a":"Single vision glasses: 2–3 working days. Progressive / bifocal lenses: 5–7 working days. High-power prescriptions may take longer. You'll receive a WhatsApp message when ready."},{"q":"Do you offer home delivery?","a":"Yes. We deliver across Chennai and major Indian cities. Free shipping on orders above ₹999. Express delivery (1–2 days) is available for ₹99."},{"q":"Can I pick up from the store?","a":"Yes. Store pickup is always free. Choose 'Store Pickup' at checkout and select your preferred store (Mogappair East or Mogappair West). We'll WhatsApp you when your order is ready."},{"q":"Can I order glasses online with my prescription?","a":"Yes. Upload a photo of your prescription during checkout, or enter values manually. Our optometrist reviews every prescription before the order goes to the lab."}]},{"title":"Products & Lenses","items":[{"q":"Are all products genuine?","a":"Yes. 100% of products sold at Power Eyes Opticals are purchased from authorised distributors. We do not sell grey market, parallel import or counterfeit products."},{"q":"What lens index should I choose?","a":"Our lens recommendation engine selects the right index based on your prescription. As a guide: mild powers (up to ±2D) use 1.56 standard; moderate (±2–4D) use 1.60; high (±4–6D) use 1.67; very high (above ±6D) use 1.74."},{"q":"Do you offer progressive lenses?","a":"Yes. We offer single vision, progressive, bifocal and occupational lenses. Progressive lenses are available from ₹3,990 with anti-reflective coating included."},{"q":"Can I add blue light filtering to any lens?","a":"Yes. Blue light filter is available as an add-on for all lens packages. We recommend it for customers who spend 4+ hours daily on screens."},{"q":"Do you sell contact lenses?","a":"Yes. We stock daily, monthly, toric and coloured contact lenses from brands including Alcon, Johnson & Johnson and Bausch & Lomb. A contact lens fitting is required for first-time wearers."}]},{"title":"Returns & Warranty","items":[{"q":"What is your return policy?","a":"You can return or exchange unworn frames within 7 days of purchase with the original bill. Prescription lenses cannot be returned unless there is a manufacturing defect. If your prescription was wrong, we will remake the lenses free of charge within 30 days."},{"q":"What does the warranty cover?","a":"All frames come with a 1-year manufacturing warranty covering defects in material and workmanship — hinge failures, coating peeling and nose pad defects. It does not cover accidental damage, scratches from normal use or lost frames."},{"q":"What if my lenses are scratched?","a":"We offer free adjustments for life on all frames purchased from us. Scratched lenses can be replaced at a discount — bring your original frame and prescription to any store."}]},{"title":"Payments","items":[{"q":"What payment methods do you accept?","a":"Online: UPI (Google Pay, PhonePe, Paytm), Credit/Debit Card, Net Banking via Razorpay. In-store: Cash, UPI, card. We also accept partial advance payment for prescription lens orders."},{"q":"Is online payment secure?","a":"Yes. All online payments are processed through Razorpay, which is PCI-DSS Level 1 compliant. We never store your card details."}]}]}$j$, 33)
) as v(slug,title,subtitle,body,ord) on conflict (org_id, slug) do nothing;
update site_pages set body = body || $j${"callout":{"title":"7-Day Easy Returns on Frames","text":"Return unworn frames within 7 days for a full refund — no questions asked."},"extra":{"icon":"✗","heading":"What's NOT Covered","items":["Accidental damage, scratches, breakage after delivery","Frames with signs of wear or alteration","Items returned after 7 days (unless manufacturing defect)","Customised or engraved products","Prescription lenses (custom-made for your eyes)","Opened contact lens boxes"]}}$j$::jsonb where slug = 'returns' and org_id = p_org;

insert into site_pages (org_id, slug, kind, title, subtitle, body, display_order)
select o.id, v.slug, 'page', v.title, v.subtitle, v.body::jsonb, v.ord from (select p_org as id) o, (values
  ('contact','Contact Us','We would love to hear from you',$j${"hours":"Mon - Sun: 10:00 AM - 9:00 PM","faqs":[{"q":"How can I book an eye test?","a":"You can book online at powereyes.in/eye-test, call us on 9840496404, or walk into any of our Mogappair stores. Appointments are free."},{"q":"What payment methods do you accept?","a":"We accept UPI (Google Pay, PhonePe, Paytm), Credit/Debit Cards, Net Banking, and Cash on Delivery for select locations."},{"q":"Do you accept prescriptions from other eye doctors?","a":"Yes, we accept valid prescriptions from any registered ophthalmologist or optometrist. Please bring the original prescription."},{"q":"What is your return and exchange policy?","a":"We offer easy returns within 7 days of purchase. Prescription glasses are eligible for lens power corrections within 30 days."},{"q":"How long does it take to get my glasses ready?","a":"Most single-vision glasses are ready in 2-3 days. Progressive or high-power lenses may take 5-7 working days."},{"q":"Do you offer home delivery?","a":"Yes, we deliver across Chennai and major Indian cities. Free shipping on orders above ₹999. Express delivery is available for ₹99."}]}$j$,34),
  ('kids','Kids Eyewear','Safe, durable and stylish glasses for children',$j${"ages":[{"range":"3–6 years","label":"Pre-School","desc":"Flexible hinges, soft nose pads, unbreakable TR90 frames"},{"range":"6–10 years","label":"Primary","desc":"Spring hinges, wide bridge, comes with warranty"},{"range":"10–14 years","label":"Middle School","desc":"Teen styles, thinner lenses, premium brands"},{"range":"14–17 years","label":"Teenage","desc":"Full adult frame styles with youth sizing"}],"safety":[{"e":"🛡️","t":"Impact Resistant","d":"Polycarbonate or Trivex lenses are 10× stronger than standard plastic — mandatory for children below 16."},{"e":"🔧","t":"Flexible Frames","d":"TR90 and memory metal frames bend without breaking — ideal for active children."},{"e":"🔵","t":"Blue Light Filter","d":"Recommended for school children who use tablets and computers for homework."},{"e":"🎨","t":"Fun Designs","d":"Bright colours, cartoon characters and patterns that children actually want to wear."},{"e":"⚙️","t":"Spring Hinges","d":"Hinges that flex outward reduce stress on the frame when children inevitably grab and bend them."},{"e":"📋","t":"Free Kids Eye Test","d":"Comprehensive children's eye test, free of charge, recommended annually from age 3."}]}$j$,35)
) as v(slug,title,subtitle,body,ord) on conflict (org_id, slug) do nothing;


  insert into site_pages (org_id, slug, kind, title, subtitle, body, show_in_nav, display_order)
  values (p_org, 'lens-guide', 'page', 'Lens Guide', 'Choose the right lenses for the way you see and live',
   $j${"sections":[
    {"icon":"👓","heading":"Single vision","body":"One prescription across the whole lens. Best for distance or reading only, and the most affordable option."},
    {"icon":"🔀","heading":"Bifocal & progressive","body":"For people who need distance and near correction. Progressives blend the two without a visible line."},
    {"icon":"💻","heading":"Blue-cut & computer lenses","body":"Reduce glare and eye strain from long hours on screens."},
    {"icon":"✨","heading":"Coatings","body":"Anti-reflective, scratch-resistant and water-repellent coatings keep lenses clear and long-lasting."},
    {"icon":"🧪","heading":"Not sure what you need?","body":"Book an eye test and our optometrist will recommend lenses for your prescription and lifestyle."}]}$j$::jsonb, false, 90)
  on conflict (org_id, slug) do nothing;

  update site_pages set is_system = true where org_id = p_org and slug in ('about', 'clinic', 'contact', 'eye-consultation', 'faq', 'guide-computer-glasses', 'guide-contact-lenses', 'guide-eyeglasses', 'guide-lenses', 'guide-sunglasses', 'hero-computer-glasses', 'hero-contact-lenses', 'hero-eyeglasses', 'hero-lenses', 'hero-sunglasses', 'kids', 'lab', 'lens-guide', 'privacy', 'returns', 'terms');
end $fn$;

revoke execute on function public.seed_site_pages(uuid) from public, anon, authenticated;

create or replace function public.trg_org_seed_pages() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.seed_site_pages(new.id); return new; end $$;
drop trigger if exists trg_org_seed_pages on organizations;
create trigger trg_org_seed_pages after insert on organizations for each row execute function public.trg_org_seed_pages();

-- Backfill every existing organisation (idempotent: on conflict do nothing).
do $$ declare o record; begin for o in select id from organizations loop perform public.seed_site_pages(o.id); end loop; end $$;

-- System pages are part of the website's structure: they can be hidden but not deleted.
create or replace function public.sp_guard_delete() returns trigger language plpgsql as $$
begin if old.is_system then raise exception 'System pages cannot be deleted. Hide the page instead.'; end if; return old; end $$;
drop trigger if exists trg_sp_guard_delete on site_pages;
create trigger trg_sp_guard_delete before delete on site_pages for each row execute function public.sp_guard_delete();

-- >>> 20261127010000_guide_accessories.sql
-- The accessories listing renders the same "Guide" button as the other
-- categories, which requests `guide-accessories`. The seed only shipped
-- guides for eyewear categories, so every accessories visit produced a 404.
-- Add a lightweight, editable guide for every organisation that already has
-- guides, keeping the API contract (`title`, `subtitle`, `body`) intact.

insert into public.site_pages (
  org_id, slug, kind, title, subtitle, body,
  is_active, show_in_nav, display_order, is_system
)
select
  g.org_id,
  'guide-accessories',
  'guide',
  'Eyewear Accessories Guide',
  'Care, cases and cleaning essentials',
  jsonb_build_object(
    'sections', jsonb_build_array(
      jsonb_build_object('heading', 'Cleaning kits', 'body', 'Use a microfibre cloth and lens-safe spray. Never use paper towels — they scratch coatings.'),
      jsonb_build_object('heading', 'Cases', 'body', 'A hard shell case protects frames from pressure in a bag. Store lenses dry and away from heat.'),
      jsonb_build_object('heading', 'Replacement parts', 'body', 'Nose pads and temple tips are consumables. Replace them when frames slip or pinch.')
    )
  )::jsonb,
  true, false, 12, true
from public.site_pages g
where g.slug = 'guide-sunglasses'
  and not exists (
    select 1 from public.site_pages p
    where p.org_id = g.org_id and p.slug = 'guide-accessories'
  );

-- >>> 20261220000000_audit_fixes.sql
-- Audit fixes (Nov 2026 production review).
-- 1. loyalty_rules: every staff member could rewrite the earn/redeem rates. Reading stays org-wide, writing is for managers and above.
drop policy if exists loyalty_rules_staff on public.loyalty_rules;
drop policy if exists loyalty_rules_read on public.loyalty_rules;
drop policy if exists loyalty_rules_write on public.loyalty_rules;
create policy loyalty_rules_read on public.loyalty_rules for select to authenticated using (org_id = public.current_org());
create policy loyalty_rules_write on public.loyalty_rules for all to authenticated using (org_id = public.current_org() and public.is_manager()) with check (org_id = public.current_org() and public.is_manager());

-- 2. organizations was readable by anyone holding the public anon key (policy org_anon: using true), exposing every tenant's legal name,
--    business email/phone and billing address. The website only needs the display name of ITS OWN organisation, via a narrow function.
drop policy if exists org_anon on public.organizations;
create or replace function public.public_store_name(p_org uuid) returns text language sql stable security definer set search_path = public as
$$ select coalesce(nullif(trim(o.name), ''), null) from public.organizations o where o.id = p_org $$;
revoke execute on function public.public_store_name(uuid) from public;
grant execute on function public.public_store_name(uuid) to anon, authenticated;
