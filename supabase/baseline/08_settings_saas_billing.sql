-- PowerOS module 08_settings_saas_billing: Settings configuration, prescription approval, subscription engine, platform alignment, enforcement, checkout billing, lifecycle
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 20261129000000_settings_configuration.sql, 20261130000000_enforce_prescription_approval.sql, 20261201000000_subscription_engine.sql, 20261127000000_platform_live_alignment.sql, 20261202000000_saas_enforcement.sql, 20261203000000_trial_on_signup.sql, 20261205000000_checkout_billing.sql, 20261206000000_subscription_lifecycle.sql

-- >>> 20261129000000_settings_configuration.sql
-- Durable organisation and branch configuration used by ERP, invoices and web.

alter table public.organizations
  add column if not exists legal_name text,
  add column if not exists business_email text,
  add column if not exists business_phone text,
  add column if not exists billing_address text,
  add column if not exists timezone text not null default 'Asia/Kolkata',
  add column if not exists currency text not null default 'INR',
  add column if not exists financial_year_start_month smallint not null default 4;
alter table public.organizations drop constraint if exists organizations_currency_check;
alter table public.organizations add constraint organizations_currency_check check (currency = 'INR');
alter table public.organizations drop constraint if exists organizations_financial_year_start_month_check;
alter table public.organizations add constraint organizations_financial_year_start_month_check check (financial_year_start_month between 1 and 12);

alter table public.branches
  add column if not exists legal_name text,
  add column if not exists gstin text,
  add column if not exists timezone text not null default 'Asia/Kolkata',
  add column if not exists opening_hours jsonb not null default '{}'::jsonb,
  add column if not exists invoice_terms text,
  add column if not exists is_default_pickup boolean not null default false,
  add column if not exists image_alt text;
with first_active as (
  select distinct on (org_id) id from public.branches
  where is_active order by org_id, code, id
)
update public.branches b set is_default_pickup=true
from first_active f where b.id=f.id
  and not exists(select 1 from public.branches x where x.org_id=b.org_id and x.is_default_pickup);
create unique index if not exists branches_one_default_pickup
  on public.branches(org_id) where is_default_pickup;
create index if not exists branches_active_pickup on public.branches(org_id,is_active,is_default_pickup);

-- Keep current server-side pricing behavior and the seed defaults aligned.
insert into public.org_settings(org_id,key,value)
select id,'max_staff_discount_pct','10'::jsonb from public.organizations
on conflict(org_id,key) do nothing;
insert into public.org_settings(org_id,key,value)
select id,'quotation_valid_days','14'::jsonb from public.organizations
on conflict(org_id,key) do nothing;
insert into public.org_settings(org_id,key,value)
select id,'lab_lead_days','5'::jsonb from public.organizations
on conflict(org_id,key) do nothing;
insert into public.org_settings(org_id,key,value)
select id,'default_supply_type','"intrastate"'::jsonb from public.organizations
on conflict(org_id,key) do nothing;
insert into public.org_settings(org_id,key,value)
select id,'default_state_of_supply','"Tamil Nadu"'::jsonb from public.organizations
on conflict(org_id,key) do nothing;

create or replace function public.set_default_pickup_branch(p_branch uuid) returns void
language plpgsql security definer set search_path=public as $$
declare v_org uuid:=public.current_org();
begin
  if v_org is null or not public.is_admin() then raise exception 'Only owners and admins can change the pickup branch' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_org::text, 0));
  if not exists(select 1 from public.branches where id=p_branch and org_id=v_org and is_active) then raise exception 'Choose an active branch'; end if;
  update public.branches set is_default_pickup=false where org_id=v_org and is_default_pickup and id<>p_branch;
  update public.branches set is_default_pickup=true where org_id=v_org and id=p_branch;
end $$;
revoke all on function public.set_default_pickup_branch(uuid) from public,anon;
grant execute on function public.set_default_pickup_branch(uuid) to authenticated;

create or replace function public.set_branch_active(p_branch uuid,p_active boolean) returns void
language plpgsql security definer set search_path=public as $$
declare v_org uuid:=public.current_org(); v_fallback uuid;
begin
  if v_org is null or not public.is_admin() then raise exception 'Only owners and admins can change branch status' using errcode='42501'; end if;
  if p_active is null then raise exception 'Choose an active status'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_org::text, 0));
  perform 1 from public.branches where id=p_branch and org_id=v_org for update;
  if not found then raise exception 'Branch not found' using errcode='42501'; end if;
  if p_active then
    update public.branches set is_active=true where id=p_branch and org_id=v_org;
    if not exists(select 1 from public.branches where org_id=v_org and is_default_pickup) then
      update public.branches set is_default_pickup=true where id=p_branch and org_id=v_org;
    end if;
  else
    if (select count(*) from public.branches where org_id=v_org and is_active)>1 then
      if exists(select 1 from public.branches where id=p_branch and org_id=v_org and is_default_pickup) then
        select id into v_fallback from public.branches where org_id=v_org and id<>p_branch and is_active order by code,id limit 1;
        update public.branches set is_default_pickup=false where id=p_branch and org_id=v_org;
        update public.branches set is_default_pickup=true where id=v_fallback;
      end if;
      update public.branches set is_active=false where id=p_branch and org_id=v_org;
    else
      raise exception 'An organisation must keep at least one active branch';
    end if;
  end if;
end $$;
revoke all on function public.set_branch_active(uuid,boolean) from public,anon;
grant execute on function public.set_branch_active(uuid,boolean) to authenticated;

-- A settings-specific audit row avoids assuming org_settings has an id column.
create or replace function public.audit_settings_change() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_old jsonb; v_new jsonb; v_org uuid;
begin
  if tg_op<>'INSERT' then v_old:=to_jsonb(old); end if;
  if tg_op<>'DELETE' then v_new:=to_jsonb(new); end if;
  v_org:=coalesce((v_new->>'org_id')::uuid,(v_old->>'org_id')::uuid);
  insert into public.audit_log(org_id,user_id,table_name,row_id,action,old_data,new_data)
  values(v_org,auth.uid(),tg_table_name,nullif(coalesce(v_new->>'id',v_old->>'id'),'')::uuid,tg_op,v_old,v_new);
  return coalesce(new,old);
end $$;
drop trigger if exists trg_org_settings_audit on public.org_settings;
create trigger trg_org_settings_audit after insert or update or delete on public.org_settings for each row execute function public.audit_settings_change();
drop trigger if exists trg_branches_settings_audit on public.branches;
create trigger trg_branches_settings_audit after insert or update or delete on public.branches for each row execute function public.audit_row();
drop trigger if exists trg_message_templates_settings_audit on public.message_templates;
create trigger trg_message_templates_settings_audit after insert or update or delete on public.message_templates for each row execute function public.audit_row();
drop trigger if exists trg_loyalty_rules_settings_audit on public.loyalty_rules;
create trigger trg_loyalty_rules_settings_audit after insert or update or delete on public.loyalty_rules for each row execute function public.audit_row();
drop trigger if exists trg_org_domains_settings_audit on public.org_domains;
create trigger trg_org_domains_settings_audit after insert or update or delete on public.org_domains for each row execute function public.audit_row();

create or replace function public.audit_organization_change() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  insert into public.audit_log(org_id,user_id,table_name,row_id,action,old_data,new_data)
  values(coalesce(new.id,old.id),auth.uid(),'organizations',coalesce(new.id,old.id),tg_op,
    case when tg_op<>'INSERT' then to_jsonb(old) end,case when tg_op<>'DELETE' then to_jsonb(new) end);
  return coalesce(new,old);
end $$;
drop trigger if exists trg_organizations_settings_audit on public.organizations;
create trigger trg_organizations_settings_audit after update on public.organizations for each row execute function public.audit_organization_change();

-- >>> 20261130000000_enforce_prescription_approval.sql
-- A prescription attached to any sale must be approved by an optometrist.
-- This is a table-boundary guard, so it also protects public.place_sale() and
-- any future sale-writing RPC from accidentally bypassing the review gate.
create or replace function public.require_approved_sale_prescription()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_review_status text;
  v_approved_by uuid;
begin
  if new.prescription_id is null then
    return new;
  end if;

  select review_status, approved_by
    into v_review_status, v_approved_by
    from public.prescriptions
   where id = new.prescription_id
     and org_id = new.org_id;

  if not found then
    raise exception 'Prescription is not available to this organisation'
      using errcode = '23503';
  end if;

  if v_review_status is distinct from 'approved' or v_approved_by is null then
    raise exception 'An optometrist must approve the prescription before a sale can be created'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sales_require_approved_prescription on public.sales;
create trigger trg_sales_require_approved_prescription
  before insert or update of prescription_id, org_id on public.sales
  for each row execute function public.require_approved_sale_prescription();

-- >>> 20261201000000_subscription_engine.sql
-- Subscription engine foundation for PowerOS SaaS (multi-tenant).
-- Adds plan entitlements schema, usage tracking, subscription lifecycle fields,
-- invoices/payments/events, and resolve_entitlements() helper.
-- Additive only; existing orgs backfilled to a grandfathered plan.

-- 1. Extend billing_plans with limits/features metadata
alter table public.billing_plans
  add column if not exists display_order int not null default 0,
  add column if not exists is_public boolean not null default true,
  add column if not exists trial_days int not null default 14,
  add column if not exists grace_days int not null default 7,
  add column if not exists max_branches int,            -- null = unlimited
  add column if not exists max_employees int,
  add column if not exists max_customers int,
  add column if not exists storage_mb int,
  add column if not exists features jsonb not null default '{}'::jsonb;

-- 2. Extend org_subscriptions with lifecycle fields
alter table public.org_subscriptions
  add column if not exists trial_ends_at timestamptz,
  add column if not exists grace_ends_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists reactivated_at timestamptz,
  add column if not exists auto_renew boolean not null default true;

-- 3. Subscription usage tracking
create table if not exists public.subscription_usage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  metric text not null,                 -- branches | employees | customers | storage_mb
  value numeric not null default 0,
  period_start timestamptz not null default date_trunc('month', now()),
  period_end timestamptz not null default (date_trunc('month', now()) + interval '1 month'),
  updated_at timestamptz not null default now(),
  unique (org_id, metric, period_start)
);
alter table public.subscription_usage enable row level security;
create policy subscription_usage_tenant on public.subscription_usage
  for select using (org_id = public.current_org());
revoke all on public.subscription_usage from anon;
grant select on public.subscription_usage to authenticated;

-- 4. Subscription invoices
create table if not exists public.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  subscription_id uuid references public.org_subscriptions(id) on delete set null,
  amount_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  currency text not null default 'INR',
  status text not null default 'issued' check (status in ('issued','paid','overdue','void','credited')),
  issued_at timestamptz not null default now(),
  due_at timestamptz,
  paid_at timestamptz,
  pdf_path text,
  created_at timestamptz not null default now()
);
alter table public.subscription_invoices enable row level security;
create policy subscription_invoices_tenant on public.subscription_invoices
  for select using (org_id = public.current_org());
revoke all on public.subscription_invoices from anon;
grant select on public.subscription_invoices to authenticated;

-- 5. Subscription payments
create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references public.subscription_invoices(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text check (provider is null or provider = 'razorpay'),
  provider_payment_id text unique,
  status text not null default 'pending' check (status in ('pending','succeeded','failed','refunded')),
  amount_minor bigint not null default 0,
  created_at timestamptz not null default now()
);
alter table public.subscription_payments enable row level security;
create policy subscription_payments_tenant on public.subscription_payments
  for select using (org_id = public.current_org());
revoke all on public.subscription_payments from anon;
grant select on public.subscription_payments to authenticated;

-- 6. Subscription events (audit)
create table if not exists public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  actor_id uuid,
  created_at timestamptz not null default now()
);
alter table public.subscription_events enable row level security;
create policy subscription_events_tenant on public.subscription_events
  for select using (org_id = public.current_org());
revoke all on public.subscription_events from anon;
grant select on public.subscription_events to authenticated;

-- 7. resolve_entitlements(org_id) -> jsonb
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

  -- Expired/suspended/cancelled: restrict writes but keep reads
  if v_status in ('expired','suspended','cancelled') then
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

-- 8. Seed default plans (inactive until platform admin activates; safe to re-run)
insert into public.billing_plans (code, name, active, price_minor, interval, trial_days, grace_days, max_branches, max_employees, max_customers, storage_mb, features, display_order, is_public)
values
  ('starter','Starter', false, 99900, 'month', 14, 7, 1, 5, 1000, 500, '{"pos":true,"prescriptions":true,"lab":"basic","lpims":"basic","finance":"basic","multi_branch_reports":false,"api_integrations":false,"priority_support":false}'::jsonb, 1, true),
  ('growth','Growth', false, 299900, 'month', 14, 7, 5, 25, 10000, 2000, '{"pos":true,"prescriptions":true,"lab":"advanced","lpims":"advanced","finance":"advanced","multi_branch_reports":true,"api_integrations":"limited","priority_support":false}'::jsonb, 2, true),
  ('enterprise','Enterprise', false, null, 'month', 14, 7, null, null, null, null, '{"pos":true,"prescriptions":true,"lab":"advanced","lpims":"advanced","finance":"advanced","multi_branch_reports":true,"api_integrations":"advanced","priority_support":true}'::jsonb, 3, true)
on conflict (code) do nothing;

-- 9. Grandfather existing orgs: create an active subscription on a hidden 'legacy' plan
insert into public.billing_plans (code, name, active, price_minor, interval, trial_days, grace_days, max_branches, max_employees, max_customers, storage_mb, features, display_order, is_public)
values ('legacy','Legacy (Grandfathered)', false, 0, 'month', 0, 30, null, null, null, null, '{"pos":true,"prescriptions":true,"lab":"advanced","lpims":"advanced","finance":"advanced","multi_branch_reports":true,"api_integrations":"advanced","priority_support":true}'::jsonb, 99, false)
on conflict (code) do nothing;

insert into public.org_subscriptions (org_id, plan_id, status, current_period_start, current_period_end)
select o.id, (select id from public.billing_plans where code='legacy'), 'active', now(), now() + interval '10 years'
from public.organizations o
where not exists (select 1 from public.org_subscriptions s where s.org_id = o.id);

-- 10. Platform users table (separate auth scope)
create table if not exists public.platform_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique,                  -- auth.users.id when linked
  email text not null unique,
  platform_role text not null default 'support' check (platform_role in ('super_admin','support','billing','read_only')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.platform_users enable row level security;
-- Only service role manages platform users; no tenant access.
revoke all on public.platform_users from anon, authenticated;

-- 11. Platform audit log
create table if not exists public.platform_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  target_type text,
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.platform_audit_logs enable row level security;
revoke all on public.platform_audit_logs from anon, authenticated;
grant select, insert on public.platform_audit_logs to service_role;

-- >>> 20261127000000_platform_live_alignment.sql
-- Align the live database with the platform/schema APIs used by
-- apps/saas-platform and apps/saas-website.
-- Idempotent: safe to re-run against the existing foundation schema.

-- ── organizations: add the columns the SaaS apps expect ──────────────────────
alter table public.organizations add column if not exists subdomain text unique;
alter table public.organizations add column if not exists address_line1 text;
alter table public.organizations add column if not exists address_line2 text;
alter table public.organizations add column if not exists city text;
alter table public.organizations add column if not exists state text;
alter table public.organizations add column if not exists pincode text;
alter table public.organizations add column if not exists country text default 'India';
alter table public.organizations add column if not exists gstin text;
alter table public.organizations add column if not exists pan text;
alter table public.organizations add column if not exists status text not null default 'trial';
alter table public.organizations add column if not exists plan text not null default 'starter';
alter table public.organizations add column if not exists trial_ends_at timestamptz;
alter table public.organizations add column if not exists subscription_id text;
alter table public.organizations add column if not exists updated_at timestamptz default now();
alter table public.organizations add column if not exists onboarding_completed_at timestamptz;
alter table public.organizations add column if not exists created_by uuid;

do $$
begin
  if not exists (
    select 1 from information_schema.table_constraints
    where table_schema = 'public' and table_name = 'organizations'
      and constraint_name = 'organizations_status_check'
  ) then
    alter table public.organizations add constraint organizations_status_check
      check (status in ('trial','active','past_due','suspended','cancelled'));
  end if;
  if not exists (
    select 1 from information_schema.table_constraints
    where table_schema = 'public' and table_name = 'organizations'
      and constraint_name = 'organizations_plan_check'
  ) then
    alter table public.organizations add constraint organizations_plan_check
      check (plan in ('starter','growth','enterprise'));
  end if;
  -- created_by stores the Supabase Auth user id. It intentionally has no FK
  -- to platform_users: SaaS customers are not platform staff.
  if exists (
    select 1 from information_schema.table_constraints
    where table_schema = 'public' and table_name = 'organizations'
      and constraint_name = 'organizations_created_by_fkey'
  ) then
    alter table public.organizations drop constraint organizations_created_by_fkey;
  end if;
end $$;

-- ── platform_users: keep legacy columns and add the names the code uses ──────
alter table public.platform_users add column if not exists role text;
alter table public.platform_users add column if not exists full_name text;
update public.platform_users set role = coalesce(role, platform_role) where role is null;

-- ── organisation memberships ─────────────────────────────────────────────────
create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (org_id, user_id)
);
alter table public.organization_members enable row level security;
create index if not exists idx_organization_members_org on public.organization_members(org_id);
create index if not exists idx_organization_members_user on public.organization_members(user_id);

-- ── platform invitations ─────────────────────────────────────────────────────
create table if not exists public.platform_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  role text not null default 'support',
  token text unique not null,
  invited_by uuid references public.platform_users(user_id),
  invited_by_name text,
  status text not null default 'pending',
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz default now()
);
alter table public.platform_invitations enable row level security;
create index if not exists idx_platform_invitations_email on public.platform_invitations(email);
create index if not exists idx_platform_invitations_token on public.platform_invitations(token);
create index if not exists idx_platform_invitations_status on public.platform_invitations(status);

-- ── subscription plans and organisation subscriptions ───────────────────────
create table if not exists public.subscription_plans (
  id text primary key,
  name text not null,
  description text,
  price_monthly numeric not null,
  price_yearly numeric not null,
  currency text default 'INR',
  max_branches int not null default 1,
  max_customers int not null,
  features text[] default '{}',
  is_active boolean default true,
  sort_order int default 0,
  created_at timestamptz default now()
);
alter table public.subscription_plans enable row level security;

insert into public.subscription_plans
  (id, name, description, price_monthly, price_yearly, max_branches, max_customers, features, sort_order)
values
  ('starter','Starter','Perfect for single-store optical shops',999,9990,1,500,ARRAY['POS billing','Basic inventory','Prescriptions','Basic reports'],1),
  ('growth','Growth','For growing multi-branch stores',2499,24990,3,10000,ARRAY['POS billing','Multi-branch','Lab & Workshop','QC & Delivery','Advanced reports','GST invoicing'],2),
  ('enterprise','Enterprise','For large optical chains',7499,74990,100,100000,ARRAY['Everything in Growth','Unlimited branches','White-label website','API access','Priority support'],3)
on conflict (id) do nothing;

create table if not exists public.organization_subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  plan_id text not null references public.subscription_plans(id),
  status text not null default 'trial',
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean default false,
  razorpay_subscription_id text unique,
  razorpay_customer_id text,
  razorpay_customer_token text,
  checkout_signature text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.organization_subscriptions enable row level security;
create index if not exists idx_org_subs_org on public.organization_subscriptions(org_id);

-- ── email verification tokens ────────────────────────────────────────────────
create table if not exists public.email_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  token text unique not null,
  expires_at timestamptz not null default now() + interval '24 hours',
  used_at timestamptz,
  created_at timestamptz default now()
);
alter table public.email_verifications enable row level security;
create index if not exists idx_email_verifications_token on public.email_verifications(token);

-- ── support tickets ──────────────────────────────────────────────────────────
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  subject text not null,
  status text not null default 'open',
  priority text not null default 'normal',
  created_by uuid references auth.users(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.support_tickets enable row level security;

create table if not exists public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_id uuid references auth.users(id),
  author_name text,
  body text not null,
  is_internal boolean default false,
  created_at timestamptz default now()
);
alter table public.support_ticket_messages enable row level security;
create index if not exists idx_support_ticket_messages_ticket on public.support_ticket_messages(ticket_id);

-- >>> 20261202000000_saas_enforcement.sql
-- SaaS enforcement layer for PowerOS: platform admin helpers, subscription
-- entitlement limits at the database, usage reporting and platform RLS.
-- Additive; safe to re-run.

-- 1. Platform admin helpers (separate authorization scope from tenants)
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.platform_users
    where user_id = auth.uid() and is_active
      and platform_role in ('super_admin','support','billing','read_only')
  );
$$;
revoke execute on function public.is_platform_admin() from public, anon, authenticated;
grant execute on function public.is_platform_admin() to authenticated, service_role;

create or replace function public.platform_role() returns text
language sql stable security definer set search_path=public as $$
  select platform_role from public.platform_users where user_id = auth.uid() and is_active limit 1;
$$;
revoke execute on function public.platform_role() from public, anon, authenticated;
grant execute on function public.platform_role() to authenticated, service_role;

create or replace function public.is_platform_super_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select coalesce(public.platform_role(), '') = 'super_admin';
$$;
revoke execute on function public.is_platform_super_admin() from public, anon, authenticated;
grant execute on function public.is_platform_super_admin() to authenticated, service_role;

-- 1b. Enforcement rollout knob (plan 9.5 / 9.6).
--   'log'     -> a limit violation is recorded (Postgres warning + an audit_log
--                row) and the write still goes through, so a mis-counted limit
--                can never lock a customer out of their own business while the
--                enforcement layer is being validated.
--   'enforce' -> violations raise 42501 and the write is refused.
-- A fresh install ships in 'log'; it is flipped from /platform once validated,
-- after which the knob itself is removed (plan 9.6).
create table if not exists public.platform_settings (
  key text primary key check (key ~ '^[a-z0-9_]+$'),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.platform_settings enable row level security;
drop policy if exists platform_settings_read on public.platform_settings;
create policy platform_settings_read on public.platform_settings
  for select to authenticated using (public.is_platform_admin());
revoke insert, update, delete on public.platform_settings from anon, authenticated;
grant select on public.platform_settings to authenticated;

insert into public.platform_settings (key, value)
values ('entitlement_enforcement', '"log"')
on conflict (key) do nothing;

create or replace function public.entitlement_enforcement()
returns text
language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select value #>> '{}' from public.platform_settings
                   where key = 'entitlement_enforcement'), 'log') = 'enforce'
      then 'enforce'
    else 'log' end;
$$;
revoke execute on function public.entitlement_enforcement() from public, anon;
grant execute on function public.entitlement_enforcement() to authenticated, service_role;

-- Records a violation that log-only mode lets through. The audit write is
-- deliberately best-effort: log-only must never itself become a way to block.
create or replace function public.entitlement_log_only(
  p_org uuid, p_table text, p_row uuid, p_detail jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  raise warning 'ENTITLEMENT LOG-ONLY: % % %', p_table, p_row, p_detail::text;
  begin
    insert into public.audit_log (org_id, table_name, row_id, action, new_data)
    values (p_org, p_table, p_row, 'ENTITLEMENT_LOG_ONLY', p_detail);
  exception when others then
    raise warning 'ENTITLEMENT LOG-ONLY: audit write failed (%), warning stands', SQLERRM;
  end;
end $$;
revoke execute on function public.entitlement_log_only(uuid, text, uuid, jsonb) from public, anon, authenticated;

-- 2. Platform tables become readable (and for super admins, writable) by platform admins
drop policy if exists platform_users_admin on public.platform_users;
create policy platform_users_admin on public.platform_users
  for select using (public.is_platform_super_admin());
drop policy if exists platform_audit_read on public.platform_audit_logs;
create policy platform_audit_read on public.platform_audit_logs
  for select using (public.is_platform_admin());
grant select, insert, update on public.platform_users to authenticated;
grant select, insert on public.platform_audit_logs to authenticated;

-- 3. Live usage counts for an organisation (branches / employees / customers / storage)
create or replace function public.org_usage(p_org uuid)
returns table(metric text, value bigint)
language sql stable security definer set search_path=public as $$
  select 'branches'::text, count(*) from public.branches where org_id = p_org and is_active
  union all
  select 'employees'::text, count(*) from public.profiles where org_id = p_org and is_approved and coalesce(deactivated,false) = false
  union all
  select 'customers'::text, count(*) from public.customers where org_id = p_org
  union all
  select 'storage_mb'::text, 0::bigint;
$$;
revoke execute on function public.org_usage(uuid) from public, anon;
grant execute on function public.org_usage(uuid) to authenticated, service_role;

-- 4. Subscription limits enforced at the database (branches & employee seats).
-- Grandfathered / legacy plans carry null limits (= unlimited), so existing orgs
-- are unaffected. Only active/trialing/grace subscriptions are enforced.
-- Both triggers consult entitlement_enforcement() above: in 'log' mode they
-- record the violation and let the write through instead of raising.
create or replace function public.enforce_branch_limit() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_max int; v_cur int;
begin
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.is_active and not coalesce(old.is_active,false)) then
    select max_branches into v_max from public.billing_plans bp
      join public.org_subscriptions s on s.plan_id = bp.id
      where s.org_id = new.org_id order by s.created_at desc limit 1;
    if v_max is not null then
      select count(*) into v_cur from public.branches where org_id = new.org_id and is_active
        and (tg_op = 'UPDATE' or id is distinct from new.id);
      -- v_cur never contains the row being written (it is not active yet on
      -- INSERT, and is excluded by is_active while still inactive on UPDATE), so
      -- the row under test must be counted explicitly or a max_branches=1 plan
      -- silently admits a second branch.
      if (v_cur + (case when tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.is_active) then 1 else 0 end)) > v_max then
        if coalesce(public.entitlement_enforcement(), 'log') = 'enforce' then
          raise exception 'Branch limit reached for your subscription plan. Upgrade to add more branches.'
            using errcode = '42501';
        end if;
        perform public.entitlement_log_only(new.org_id, tg_table_name, new.id, jsonb_build_object(
          'limit', 'branches', 'max', v_max, 'current', v_cur, 'op', tg_op));
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_enforce_branch_limit on public.branches;
create trigger trg_enforce_branch_limit before insert or update on public.branches
  for each row execute function public.enforce_branch_limit();

create or replace function public.enforce_employee_limit() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_max int; v_cur int;
begin
  if new.org_id is null then return new; end if;
  if new.is_approved and (tg_op = 'INSERT' or (tg_op = 'UPDATE' and not coalesce(old.is_approved,false))) then
    select max_employees into v_max from public.billing_plans bp
      join public.org_subscriptions s on s.plan_id = bp.id
      where s.org_id = new.org_id order by s.created_at desc limit 1;
    if v_max is not null then
      select count(*) into v_cur from public.profiles
        where org_id = new.org_id and is_approved and coalesce(deactivated,false) = false
          and id is distinct from new.id;
      if (v_cur + (case when new.is_approved then 1 else 0 end)) > v_max then
        if coalesce(public.entitlement_enforcement(), 'log') = 'enforce' then
          raise exception 'Employee seat limit reached for your subscription plan. Upgrade to invite more staff.'
            using errcode = '42501';
        end if;
        perform public.entitlement_log_only(new.org_id, tg_table_name, new.id, jsonb_build_object(
          'limit', 'employees', 'max', v_max, 'current', v_cur, 'op', tg_op));
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_enforce_employee_limit on public.profiles;
create trigger trg_enforce_employee_limit before insert or update on public.profiles
  for each row execute function public.enforce_employee_limit();

-- 5. Platform announcements & support tickets (company-visible, platform-managed)
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null, body text not null,
  target text not null default 'all' check (target in ('all','trialing','past_due','expired')),
  published_at timestamptz not null default now(),
  expires_at timestamptz,
  created_by uuid
);
alter table public.announcements enable row level security;
create policy announcements_read on public.announcements for select using (true);
revoke all on public.announcements from anon;
grant select on public.announcements to authenticated;
grant select, insert, update, delete on public.announcements to service_role;

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  subject text not null, body text,
  status text not null default 'open' check (status in ('open','pending','resolved','closed')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  created_by uuid, assigned_to uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.support_tickets enable row level security;
create policy support_tickets_tenant on public.support_tickets
  for select using (org_id = public.current_org());
create policy support_tickets_tenant_insert on public.support_tickets
  for insert with check (org_id = public.current_org());
revoke all on public.support_tickets from anon;
grant select, insert, update on public.support_tickets to authenticated;
grant select, insert, update, delete on public.support_tickets to service_role;

-- 6. Tenant-managed subscription writes (owner/admin only, org-scoped)
create or replace function public.is_org_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and org_id = public.current_org()
      and role_key in ('owner','admin') and is_approved and coalesce(deactivated,false) = false
  );
$$;
revoke execute on function public.is_org_admin() from public, anon;
grant execute on function public.is_org_admin() to authenticated, service_role;

drop policy if exists org_subscriptions_tenant_select on public.org_subscriptions;
create policy org_subscriptions_tenant_select on public.org_subscriptions
  for select using (org_id = public.current_org());
drop policy if exists org_subscriptions_tenant_write on public.org_subscriptions;
create policy org_subscriptions_tenant_write on public.org_subscriptions
  for insert with check (org_id = public.current_org() and public.is_org_admin());
drop policy if exists org_subscriptions_tenant_update on public.org_subscriptions;
create policy org_subscriptions_tenant_update on public.org_subscriptions
  for update using (org_id = public.current_org() and public.is_org_admin())
  with check (org_id = public.current_org());
grant select, insert, update on public.org_subscriptions to authenticated;

drop policy if exists subscription_events_tenant_insert on public.subscription_events;
create policy subscription_events_tenant_insert on public.subscription_events
  for insert with check (org_id = public.current_org());
grant insert on public.subscription_events to authenticated;

-- >>> 20261203000000_trial_on_signup.sql
-- Trial-on-signup + subscription lifecycle correctness.
-- 1. Widen org_subscriptions.status to the full lifecycle (the foundation CHECK
--    only allowed inactive/trialing/active/past_due/cancelled, so 'expired' and
--    'suspended' written by the platform workspace would have been rejected).
-- 2. create_organisation() now starts a trial so a brand-new company is never
--    stuck in status 'none' (which blocks every write).

-- ── 1. Full lifecycle status ──────────────────────────────────────────────────
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.org_subscriptions'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%status%';
  if c is not null then
    execute format('alter table public.org_subscriptions drop constraint %I', c);
  end if;
end $$;

alter table public.org_subscriptions
  add constraint org_subscriptions_status_check
  check (status in ('inactive','trialing','active','payment_pending','payment_failed',
                    'past_due','expired','suspended','cancelled'));

-- ── 2. Organisation onboarding starts a trial ────────────────────────────────
create or replace function public.create_organisation(p_name text, p_branch_name text, p_branch_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_org uuid; v_br uuid; v_name text;
  v_plan uuid; v_days int; v_end timestamptz;
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users where id = v_uid and email_confirmed_at is not null) then raise exception 'Confirm your email first'; end if;
  if exists (select 1 from profiles where id = v_uid and org_id is not null and is_approved) then raise exception 'You already belong to an organisation'; end if;
  -- First-run bootstrap (no approved member yet), or an allow-listed platform
  -- operator (legacy table or the platform_users scope). Everything else is
  -- invitation-only. Keyed on members rather than organisation rows so the demo
  -- tenant seeded by 0001_foundation cannot lock a fresh install out of setup.
  if exists (select 1 from profiles where org_id is not null and is_approved)
     and not exists (select 1 from platform_admins where user_id = v_uid)
     and not exists (select 1 from platform_users where user_id = v_uid and is_active) then
    raise exception 'Organisation creation is by invitation only' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 or length(trim(coalesce(p_branch_name, ''))) < 2 or length(trim(coalesce(p_branch_code, ''))) < 1 then raise exception 'Organisation and branch names are required'; end if;

  insert into organizations (name) values (trim(p_name)) returning id into v_org;

  -- Trial: prefer an active public plan, fall back to any public plan, then any
  -- plan. A new organisation must never land in status 'none' (writes blocked).
  select id, trial_days into v_plan, v_days from public.billing_plans
    where is_public and active order by display_order limit 1;
  if v_plan is null then
    select id, trial_days into v_plan, v_days from public.billing_plans
      where is_public order by display_order limit 1;
  end if;
  if v_plan is null then
    select id, trial_days into v_plan, v_days from public.billing_plans
      order by display_order limit 1;
  end if;

  if v_plan is not null then
    v_end := now() + make_interval(days => coalesce(nullif(v_days, 0), 14));
    insert into public.org_subscriptions
      (org_id, plan_id, status, trial_ends_at, current_period_start, current_period_end, auto_renew)
    values (v_org, v_plan, 'trialing', v_end, now(), v_end, true);
    insert into public.subscription_events (org_id, event_type, payload, actor_id)
    values (v_org, 'subscription.trial_started',
            jsonb_build_object('plan_id', v_plan, 'trial_days', coalesce(v_days, 14)), v_uid);
  end if;

  insert into branches (org_id, code, name) values (v_org, upper(trim(p_branch_code)), trim(p_branch_name)) returning id into v_br;
  select coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''), split_part(email, '@', 1)) into v_name from auth.users where id = v_uid;
  insert into profiles (id, org_id, full_name, role_key, branch_id, is_approved, deactivated) values (v_uid, v_org, v_name, 'owner', v_br, true, false)
  on conflict (id) do update set org_id = v_org, role_key = 'owner', branch_id = v_br, is_approved = true, deactivated = false;
  return v_org;
end $$;

grant execute on function public.create_organisation(text, text, text) to authenticated;
revoke execute on function public.create_organisation(text, text, text) from anon, public;

-- >>> 20261205000000_checkout_billing.sql
-- 20261205000000_checkout_billing.sql
-- Subscription checkout (plan phase 3): link a Razorpay order to an invoice,
-- number tax invoices sequentially, make webhook events replay-safe, and hold the
-- platform's own GST identity.
--
-- Money stays privileged. subscription_invoices / subscription_payments keep their
-- SELECT-only RLS (20261201000000), so a tenant session can never insert an invoice
-- or mark one paid. Only server actions that have verified a Razorpay signature and
-- the webhook — both running through supabaseBilling() — can settle a payment.

-- 1. Invoice <-> Razorpay order linkage, plus the plan being purchased.
alter table public.subscription_invoices
  add column if not exists provider_order_id text,
  add column if not exists plan_id uuid references public.billing_plans(id),
  add column if not exists invoice_no text;

create unique index if not exists subscription_invoices_provider_order_key
  on public.subscription_invoices (provider_order_id)
  where provider_order_id is not null;

create unique index if not exists subscription_invoices_invoice_no_key
  on public.subscription_invoices (invoice_no)
  where invoice_no is not null;

create index if not exists subscription_invoices_org_status_idx
  on public.subscription_invoices (org_id, status, issued_at desc);

-- 2. Sequential GST invoice numbers: INV-YYYYMM-00001.
--    Assigned in the database so the checkout action and the webhook cannot drift.
create sequence if not exists public.subscription_invoice_seq;

create or replace function public.assign_subscription_invoice_no()
returns trigger
language plpgsql
set search_path = public as $$
begin
  if new.invoice_no is null or new.invoice_no = '' then
    new.invoice_no := 'INV-' || to_char(coalesce(new.issued_at, now()), 'YYYYMM')
                   || '-' || lpad(nextval('public.subscription_invoice_seq')::text, 5, '0');
  end if;
  return new;
end $$;

drop trigger if exists subscription_invoice_no on public.subscription_invoices;
create trigger subscription_invoice_no
  before insert on public.subscription_invoices
  for each row execute function public.assign_subscription_invoice_no();

-- 3. Webhook replay protection. provider_payment_id is already unique on
--    subscription_payments; this makes *any* Razorpay event idempotent, including
--    ones that do not carry a payment id.
alter table public.subscription_events
  add column if not exists provider_event_id text;

create unique index if not exists subscription_events_provider_event_key
  on public.subscription_events (provider_event_id)
  where provider_event_id is not null;

create index if not exists subscription_events_org_type_idx
  on public.subscription_events (org_id, event_type, created_at desc);

-- 4. The platform's own GST details. Not per-tenant: PowerOS issues these invoices,
--    so a single rate + GSTIN lives in platform_settings (platform admins only).
insert into public.platform_settings (key, value) values
  ('saas_gst_rate_bp', '1800'),
  ('saas_gstin', '""')
on conflict (key) do nothing;

-- billing_plans is a price catalogue: names, prices and limits are meant to be read
-- by every signed-in tenant. It ships with RLS on and no policy at all, so the app
-- was reading an empty plan list (only superuser test scripts could see the rows).
drop policy if exists billing_plans_read on public.billing_plans;
create policy billing_plans_read on public.billing_plans
  for select to authenticated using (true);

-- The GSTIN has to appear on the customer's own tax invoice, but platform_settings
-- itself is platform-admin only. This exposes just those two non-sensitive values.
create or replace function public.platform_billing_identity()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'gstin', coalesce((select value #>> '{}' from public.platform_settings where key = 'saas_gstin'), ''),
    'gst_rate_bp', coalesce((select (value #>> '{}')::int from public.platform_settings where key = 'saas_gst_rate_bp'), 1800)
  );
$$;
revoke execute on function public.platform_billing_identity() from public, anon;
grant execute on function public.platform_billing_identity() to authenticated, service_role;

-- 5. Settlement: the single place a payment becomes a paid invoice and an active
--    subscription. Idempotent, so the browser callback and the Razorpay webhook can
--    both call it and only the first one does the work.
--
--    EXECUTE is revoked from anon/authenticated on purpose. A tenant that could call
--    this directly could mark its own invoice paid without paying, so only the
--    service role reaches it — after the caller has verified a Razorpay signature.
create or replace function public.settle_subscription_payment(
  p_org_id uuid,
  p_invoice_id uuid,
  p_provider_order_id text,
  p_provider_payment_id text,
  p_amount_minor bigint,
  p_provider text default 'razorpay'
)
returns jsonb
language plpgsql
security definer
set search_path = public as $$
declare
  v_invoice public.subscription_invoices%rowtype;
  v_sub     public.org_subscriptions%rowtype;
  v_plan    public.billing_plans%rowtype;
  v_end     timestamptz;
begin
  select * into v_invoice
    from public.subscription_invoices
   where (p_invoice_id is not null and id = p_invoice_id)
      or (p_invoice_id is null and p_provider_order_id is not null and provider_order_id = p_provider_order_id)
   limit 1;
  if not found then
    raise exception 'subscription invoice not found';
  end if;
  if p_org_id is not null and v_invoice.org_id <> p_org_id then
    raise exception 'subscription invoice belongs to another organisation';
  end if;

  -- Replay / double callback: settle exactly once, report success either way.
  if v_invoice.status = 'paid' then
    return jsonb_build_object('ok', true, 'already_paid', true,
                              'invoice_id', v_invoice.id, 'invoice_no', v_invoice.invoice_no,
                              'org_id', v_invoice.org_id);
  end if;

  -- provider_payment_id is UNIQUE, so a concurrent replay lands here and is ignored.
  begin
    insert into public.subscription_payments
      (invoice_id, org_id, provider, provider_payment_id, status, amount_minor)
    values
      (v_invoice.id, v_invoice.org_id, p_provider, p_provider_payment_id, 'succeeded', p_amount_minor);
  exception when unique_violation then
    null;
  end;

  update public.subscription_invoices
     set status = 'paid', paid_at = coalesce(paid_at, now())
   where id = v_invoice.id;

  select * into v_plan from public.billing_plans where id = v_invoice.plan_id;
  if found then
    v_end := now() + case when v_plan.interval = 'year' then interval '1 year' else interval '1 month' end;

    select * into v_sub from public.org_subscriptions
     where org_id = v_invoice.org_id
     order by created_at desc limit 1;

    if not found then
      insert into public.org_subscriptions
        (org_id, plan_id, status, provider, provider_subscription_id,
         current_period_start, current_period_end, auto_renew)
      values
        (v_invoice.org_id, v_plan.id, 'active', p_provider, p_provider_payment_id, now(), v_end, true);
    else
      update public.org_subscriptions
         set plan_id = v_plan.id,
             status = 'active',
             provider = p_provider,
             provider_subscription_id = p_provider_payment_id,
             current_period_start = case when current_period_end is null or current_period_end < now()
                                         then now() else current_period_start end,
             current_period_end = greatest(coalesce(current_period_end, now()), now())
                                + case when v_plan.interval = 'year' then interval '1 year' else interval '1 month' end,
             auto_renew = true,
             cancelled_at = null,
             grace_ends_at = null,
             reactivated_at = case when status in ('cancelled','expired','suspended') then now() else reactivated_at end
       where id = v_sub.id;
    end if;
  end if;

  insert into public.subscription_events (org_id, event_type, payload)
  values (v_invoice.org_id, 'subscription.payment_succeeded', jsonb_build_object(
    'invoice_id', v_invoice.id,
    'invoice_no', v_invoice.invoice_no,
    'provider_order_id', v_invoice.provider_order_id,
    'provider_payment_id', p_provider_payment_id,
    'amount_minor', p_amount_minor,
    'plan_id', v_invoice.plan_id));

  return jsonb_build_object('ok', true, 'already_paid', false,
                            'invoice_id', v_invoice.id, 'invoice_no', v_invoice.invoice_no,
                            'org_id', v_invoice.org_id);
end $$;

revoke execute on function public.settle_subscription_payment(uuid, uuid, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.settle_subscription_payment(uuid, uuid, text, text, bigint, text)
  to service_role;

-- >>> 20261206000000_subscription_lifecycle.sql
-- 20261206000000_subscription_lifecycle.sql
-- Trial / renewal expiry (plan phase 3): one SQL function owns every lifecycle
-- transition so the cron, the edge function and a platform admin all behave
-- identically — and so the behaviour is testable straight from the DB test suite.
--
-- Nothing here ever deletes tenant data. An expired subscription only flips status:
-- reads, exports, billing and support stay open (plan non-goal: no data deletion).

create or replace function public.run_subscription_lifecycle()
returns jsonb
language plpgsql
security definer
set search_path = public as $$
declare
  v_trial_expired  int := 0;
  v_past_due      int := 0;
  v_grace_expired int := 0;
  v_cancelled     int := 0;
  n               int;
begin
  -- 1. Trial ran out. New signups always get a trial (20261203000000), so this is
  --    the transition that turns an abandoned signup into an expired tenant.
  with due as (
    update public.org_subscriptions
       set status = 'expired', updated_at = now()
     where status = 'trialing'
       and trial_ends_at is not null
       and trial_ends_at <= now()
    returning id, org_id, trial_ends_at
  )
  insert into public.subscription_events (org_id, event_type, payload)
  select org_id, 'subscription.trial_expired',
         jsonb_build_object('subscription_id', id, 'trial_ends_at', trial_ends_at)
    from due;
  get diagnostics n = row_count; v_trial_expired := n;

  -- 2. Paid period ended and auto-renew did not land -> grace window, not a hard stop.
  --    grace_days comes from the plan (default 7) so the platform sets the policy.
  update public.org_subscriptions s
     set status = 'past_due',
         grace_ends_at = now() + make_interval(days => coalesce(p.grace_days, 7)),
         updated_at = now()
    from public.billing_plans p
   where s.plan_id = p.id
     and s.status in ('active', 'payment_pending')
     and s.current_period_end is not null
     and s.current_period_end <= now()
     and (s.grace_ends_at is null or s.grace_ends_at <= now());
  get diagnostics n = row_count; v_past_due := n;

  -- Same transition for a subscription with no plan attached: fall back to 7 days.
  update public.org_subscriptions
     set status = 'past_due',
         grace_ends_at = now() + make_interval(days => 7),
         updated_at = now()
   where plan_id is null
     and status in ('active', 'payment_pending')
     and current_period_end is not null
     and current_period_end <= now()
     and (grace_ends_at is null or grace_ends_at <= now());
  get diagnostics n = row_count; v_past_due := v_past_due + n;

  -- 3. Grace window over -> expired. Writes stop, everything else stays reachable.
  with due as (
    update public.org_subscriptions
       set status = 'expired', grace_ends_at = null, updated_at = now()
     where status = 'past_due'
       and grace_ends_at is not null
       and grace_ends_at <= now()
    returning id, org_id, grace_ends_at
  )
  insert into public.subscription_events (org_id, event_type, payload)
  select org_id, 'subscription.expired',
         jsonb_build_object('subscription_id', id, 'grace_ended_at', grace_ends_at)
    from due;
  get diagnostics n = row_count; v_grace_expired := n;

  -- 4. Cancelled at the end of the period it already paid for.
  with due as (
    update public.org_subscriptions
       set status = 'expired', updated_at = now()
     where status = 'cancelled'
       and current_period_end is not null
       and current_period_end <= now()
    returning id, org_id, current_period_end
  )
  insert into public.subscription_events (org_id, event_type, payload)
  select org_id, 'subscription.expired',
         jsonb_build_object('subscription_id', id, 'period_end', current_period_end)
    from due;
  get diagnostics n = row_count; v_cancelled := n;

  return jsonb_build_object(
    'ok', true,
    'trial_expired', v_trial_expired,
    'moved_to_past_due', v_past_due,
    'grace_expired', v_grace_expired,
    'cancelled_expired', v_cancelled);
end $$;

-- Owned by the scheduler, not by tenants: triggering your own expiry early is
-- pointless but should not be reachable from a session either.
revoke execute on function public.run_subscription_lifecycle() from public, anon, authenticated;
grant execute on function public.run_subscription_lifecycle() to service_role;

-- Scheduled run. pg_cron is an extension the project owner enables from the
-- Supabase dashboard (same note as 0015_crm_automation.sql), so the schedule is
-- installed only when it is actually present — a fresh local `db reset` skips it
-- cleanly instead of failing. The edge function `subscription-lifecycle` is the
-- fallback/manual trigger for environments without pg_cron.
do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- Re-running the migration must not stack duplicate schedules.
    if exists (select 1 from cron.job where jobname = 'subscription-lifecycle') then
      perform cron.unschedule('subscription-lifecycle');
    end if;
    perform cron.schedule('subscription-lifecycle', '*/15 * * * *',
                          $$select public.run_subscription_lifecycle()$$);
  end if;
end $do$;
