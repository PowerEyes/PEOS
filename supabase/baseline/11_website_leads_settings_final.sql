-- PowerOS module 11_website_leads_settings_final: Clinical services, website page fixes, SaaS leads, placeholder links, settings control plane, owner invitation, final grants allow-list and storefront/sale fixes
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 20261227000000_clinical_services.sql, 20261227000000_website_pages_fix.sql, 20261228000000_saas_leads_public_plans.sql, 20261228000000_website_restore_fix.sql, 20261229000000_clear_placeholder_links.sql, 20261230000000_owner_invitation.sql, 20270101000000_complete_grants_allowlist.sql, 20270101000010_prescription_approval_resolution.sql, 20270101000020_customer_phone_merge.sql, 20270101000030_next_code_org_guard.sql, 20270102000000_storefront_checkout_compat.sql, 20270103000000_place_sale_service_org.sql, 20270105000000_backfill_sale_events.sql

-- >>> 20261227000000_clinical_services.sql
-- Clinical services shown on the storefront (/clinical-services), edited in Website → Clinical services.
create table if not exists public.clinical_services (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  slug text not null, title text not null, category text not null default 'Eye Examination',
  short_description text not null default '', description text not null default '',
  benefits jsonb not null default '[]'::jsonb, tests jsonb not null default '[]'::jsonb,
  icon text not null default '👁️', hero_image text, booking_label text not null default 'Book an Appointment',
  is_active boolean not null default true, display_order integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, slug)
);
create index if not exists clinical_services_org_active_order_idx on public.clinical_services (org_id, is_active, display_order);
alter table public.clinical_services enable row level security;
drop policy if exists clinical_services_public_read on public.clinical_services;
drop policy if exists clinical_services_staff_read on public.clinical_services;
drop policy if exists clinical_services_admin_write on public.clinical_services;
create policy clinical_services_public_read on public.clinical_services for select to anon, authenticated using (is_active and org_id = public.request_org());
create policy clinical_services_staff_read on public.clinical_services for select to authenticated using (org_id = public.current_org());
create policy clinical_services_admin_write on public.clinical_services for all to authenticated using (org_id = public.current_org() and public.is_admin()) with check (org_id = public.current_org() and public.is_admin());
revoke insert, update, delete on public.clinical_services from anon;
drop trigger if exists audit_clinical_services on public.clinical_services;
create trigger audit_clinical_services after insert or update or delete on public.clinical_services for each row execute function public.audit_row();

-- Seed starter clinical service data per tenant. Operators may edit/delete in Website Controller.
insert into public.clinical_services (org_id, slug, title, category, short_description, description, benefits, tests, icon, display_order)
select o.id,v.slug,v.title,v.category,v.short_description,v.description,v.benefits::jsonb,v.tests::jsonb,v.icon,v.ord
from public.organizations o cross join (values
('comprehensive-eye-examination','Comprehensive Eye Examination','Eye Examination','A complete assessment of vision and eye health.','Our comprehensive examination combines vision testing, refraction and eye-health screening to help understand your vision needs and recommend the next steps.','["Understand your current vision","Check refractive needs","Screen for common eye-health concerns","Receive personalised recommendations"]','["Visual acuity","Refraction","Binocular vision screening","Eye-health assessment"]','👁️',1),
('pediatric-eye-examination','Pediatric Eye Examination','Children’s Eye Care','Child-friendly vision and eye-health assessment.','A child-focused assessment designed around age, communication and visual development.','["Age-appropriate testing","Visual development review","Guidance for parents","Follow-up recommendations"]','["Visual acuity","Refraction as appropriate","Binocular vision screening","Eye-health assessment"]','🧒',2),
('myopia-management','Myopia Management Consultation','Myopia Management','Review progressing myopia and management options.','A consultation to review a child’s myopia, progression history and clinically appropriate management choices.','["Review myopia progression","Discuss evidence-based options","Personalised follow-up plan"]','["Refraction review","Visual habits review","Clinical suitability assessment"]','🔎',3),
('contact-lens-assessment','Contact Lens Assessment','Contact Lens Care','Assessment and guidance for contact lens wear.','Professional assessment for contact lens suitability, fitting, handling and care.','["Fitting guidance","Handling and hygiene education","Follow-up advice"]','["Suitability assessment","Fit evaluation","Handling instruction"]','🫧',4),
('binocular-vision-assessment','Binocular Vision Assessment','Binocular Vision','Assess how both eyes work together.','Assessment of visual comfort, alignment and coordination when clinically indicated.','["Visual comfort review","Coordination assessment","Recommendations and referral guidance"]','["Cover test","Binocular function","Near-point assessment as indicated"]','🎯',5),
('follow-up-examination','Follow-up Examination','Follow-up Care','Review symptoms, treatment or prescription changes.','Follow-up appointment to review your previous examination and progress.','["Review previous findings","Monitor changes","Update recommendations"]','["History review","Relevant repeat tests","Plan review"]','📋',6)
) v(slug,title,category,short_description,description,benefits,tests,icon,ord)
where not exists(select 1 from public.clinical_services s where s.org_id=o.id and s.slug=v.slug)
on conflict (org_id, slug) do nothing;

-- >>> 20261227000000_website_pages_fix.sql
-- Website page 404 fix.
--
-- Two independent problems made /about (and every other CMS-backed storefront
-- route) render the 404 component even when the row existed:
--   1. getOrgId() only checked org_domains + DEFAULT_ORG_ID, so an unmapped host
--      produced no org and the page read silently returned null.
--   2. request_org() only read the x-site-host header, which the storefront
--      never sent, so RLS could resolve a different org than the app did.
--
-- This migration aligns RLS with the host actually being browsed and adds a
-- safe, admin-only restore path for built-in pages. Existing rows are never
-- overwritten: seed_site_pages() inserts missing rows with ON CONFLICT DO NOTHING.

create or replace function public.request_org()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  with hdr as (
    select coalesce(
      nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-site-host',
      nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-host',
      nullif(current_setting('request.headers', true), '')::jsonb ->> 'host'
    ) as host
  )
  select coalesce(
    public.current_org(),
    (select public.resolve_org(host) from hdr),
    public.default_org()
  );
$$;
revoke execute on function public.request_org() from public;
grant execute on function public.request_org() to anon, authenticated, service_role;

-- Admin-only restore. Calls the existing seed (missing rows only), so a page an
-- operator intentionally hid is left hidden and no edited content is replaced.
create or replace function public.admin_restore_site_pages()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := public.current_org();
  v_before integer;
  v_after integer;
begin
  if v_org is null then
    raise exception 'No organisation is selected for this account.';
  end if;
  if not public.is_admin() then
    raise exception 'Only administrators can restore website pages.';
  end if;
  if to_regprocedure('public.seed_site_pages(uuid)') is null then
    raise exception 'The site_pages seed function is missing; apply 20261219000000_site_pages_defaults.sql first.';
  end if;
  select count(*) into v_before from public.site_pages where org_id = v_org;
  perform public.seed_site_pages(v_org);
  select count(*) into v_after from public.site_pages where org_id = v_org;
  return v_after - v_before;
end $$;
revoke execute on function public.admin_restore_site_pages() from public, anon;
grant execute on function public.admin_restore_site_pages() to authenticated;

-- Repair every existing tenant (including organisations created before the
-- seed trigger existed). Idempotent and additive only.
do $$
declare o record;
begin
  if to_regprocedure('public.seed_site_pages(uuid)') is not null then
    for o in select id from organizations loop
      perform public.seed_site_pages(o.id);
    end loop;
  end if;
end $$;

-- >>> 20261228000000_saas_leads_public_plans.sql
-- SaaS marketing site ⇄ platform console. Companies are created by the platform team (invitation-only,
-- see create_organisation), so the marketing site collects LEADS that platform admins convert.
create table if not exists public.saas_leads (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  business_name text not null check (length(trim(business_name)) between 2 and 160),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  phone text check (phone is null or length(phone) between 7 and 20),
  branches int check (branches is null or branches between 1 and 1000),
  plan_code text,
  message text check (message is null or length(message) <= 1000),
  status text not null default 'new' check (status in ('new','contacted','converted','rejected')),
  note text,
  handled_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists saas_leads_open_email on public.saas_leads (lower(email)) where status in ('new','contacted');
alter table public.saas_leads enable row level security;
revoke all on public.saas_leads from anon, authenticated;
grant select, update on public.saas_leads to authenticated;
drop policy if exists saas_leads_platform_read on public.saas_leads;
create policy saas_leads_platform_read on public.saas_leads for select to authenticated using (public.is_platform_admin());
drop policy if exists saas_leads_platform_update on public.saas_leads;
create policy saas_leads_platform_update on public.saas_leads for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

-- Public price list for the marketing site: only active, public plans, only customer-facing columns.
create or replace function public.public_plans() returns table (code text, name text, price_minor bigint, currency text, "interval" text, trial_days int, max_branches int, max_employees int, max_customers int, storage_mb int, features jsonb)
language sql stable security definer set search_path = public as $$
  select code, name, price_minor, currency, "interval", trial_days, max_branches, max_employees, max_customers, storage_mb, features
  from public.billing_plans where active and is_public order by display_order $$;
revoke execute on function public.public_plans() from public;
grant execute on function public.public_plans() to anon, authenticated, service_role;

-- >>> 20261228000000_website_restore_fix.sql
-- Follow-up to 20261227000000: to_regclass() looks up relations, not functions,
-- so the restore action and backfill were skipped even though seed_site_pages
-- exists. Use to_regprocedure() and re-run the idempotent seed for every org.

create or replace function public.admin_restore_site_pages()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := public.current_org();
  v_before integer;
  v_after integer;
begin
  if v_org is null then
    raise exception 'No organisation is selected for this account.';
  end if;
  if not public.is_admin() then
    raise exception 'Only administrators can restore website pages.';
  end if;
  if to_regprocedure('public.seed_site_pages(uuid)') is null then
    raise exception 'The site_pages seed function is missing; apply 20261219000000_site_pages_defaults.sql first.';
  end if;
  select count(*) into v_before from public.site_pages where org_id = v_org;
  perform public.seed_site_pages(v_org);
  select count(*) into v_after from public.site_pages where org_id = v_org;
  return v_after - v_before;
end $$;
revoke execute on function public.admin_restore_site_pages() from public, anon;
grant execute on function public.admin_restore_site_pages() to authenticated;

do $$
declare o record;
begin
  if to_regprocedure('public.seed_site_pages(uuid)') is not null then
    for o in select id from organizations loop
      perform public.seed_site_pages(o.id);
    end loop;
  end if;
end $$;

-- >>> 20261229000000_clear_placeholder_links.sql
-- Placeholder "#" links are dead; clear them. Storefront hides socials with no URL.
update website_content set cta_link = null where cta_link = '#';
update website_content set cta2_link = null where cta2_link = '#';
update website_sections set cta_link = null where cta_link = '#';
update offers set cta_href = null where cta_href = '#';

-- >>> 20261230000000_owner_invitation.sql
-- Platform-registered companies invite their first owner. Only the service role can insert
-- invitations (no INSERT policy; invite_staff() still refuses role 'owner').
alter table staff_invitations drop constraint if exists staff_invitations_role_key_check;
alter table staff_invitations add constraint staff_invitations_role_key_check check (role_key = any (array['owner','admin','branch_manager','staff','optometrist','sales_executive','cashier','inventory_manager','lab_technician','accountant','receptionist']));

-- >>> 20270101000000_complete_grants_allowlist.sql
-- Phase 0 S1: complete the grants allowlist.
-- Forward hardening only; supplied for staging, never applied to live.
--
-- Supersedes the blanket grants in 20261222000000_harden_grants.sql and the
-- partial seven-name rollback in 20261230000000_settings_hardening.sql.
-- Signature-qualified on purpose: name-based loops can hit overloads or skip a
-- function that was redefined as invoker. Tenant-safe helpers and guarded Phase 2
-- RPCs keep their existing grants; everything below is service/scheduler-only.

revoke all on function public.seed_org_permissions(uuid) from public, anon, authenticated;
grant execute on function public.seed_org_permissions(uuid) to service_role;

revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

revoke all on function public.resolve_entitlements(uuid) from public, anon, authenticated;
grant execute on function public.resolve_entitlements(uuid) to service_role;

revoke all on function public.org_usage(uuid) from public, anon, authenticated;
grant execute on function public.org_usage(uuid) to service_role;

revoke all on function public.settle_subscription_payment(uuid, uuid, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.settle_subscription_payment(uuid, uuid, text, text, bigint, text)
  to service_role;

revoke all on function public.run_subscription_lifecycle() from public, anon, authenticated;
grant execute on function public.run_subscription_lifecycle() to service_role;

-- The ERP subscription print route now fetches this through the audited service
-- client after tenant RLS has already verified the invoice.
revoke all on function public.platform_billing_identity() from public, anon, authenticated;
grant execute on function public.platform_billing_identity() to service_role;

revoke all on function public.backfill_grandfather_subscriptions() from public, anon, authenticated;
grant execute on function public.backfill_grandfather_subscriptions() to service_role;

-- No-arg scheduler overload only. refresh_subscription_usage(uuid) has its own
-- own-org/platform-admin guard and intentionally remains tenant-callable.
revoke all on function public.refresh_subscription_usage() from public, anon, authenticated;
grant execute on function public.refresh_subscription_usage() to service_role;

-- Trigger/admin wrappers call these as definer; tenants must never call directly.
revoke all on function public.seed_site_pages(uuid) from public, anon, authenticated;
grant execute on function public.seed_site_pages(uuid) to service_role;

revoke all on function public.backup_tables() from public, anon, authenticated;
grant execute on function public.backup_tables() to service_role;

-- The storefront resolves tenant hosts through serviceDb(); resolve_org(text)
-- remains the anonymous path and keeps its grant.
revoke all on function public.org_for_host(text) from public, anon, authenticated;
grant execute on function public.org_for_host(text) to service_role;

revoke all on function public.entitlement_log_only(uuid, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.entitlement_log_only(uuid, text, uuid, jsonb)
  to service_role;

-- Fail the migration if the allowlist was not applied exactly.
do $$
declare
  v_sig text;
  v_oid oid;
  v_service_only text[] := array[
    'public.seed_org_permissions(uuid)',
    'public.rate_limit_hit(text, integer, integer)',
    'public.resolve_entitlements(uuid)',
    'public.org_usage(uuid)',
    'public.settle_subscription_payment(uuid, uuid, text, text, bigint, text)',
    'public.run_subscription_lifecycle()',
    'public.platform_billing_identity()',
    'public.backfill_grandfather_subscriptions()',
    'public.refresh_subscription_usage()',
    'public.seed_site_pages(uuid)',
    'public.backup_tables()',
    'public.org_for_host(text)',
    'public.entitlement_log_only(uuid, text, uuid, jsonb)'
  ];
begin
  foreach v_sig in array v_service_only loop
    select p.oid into v_oid from pg_proc p where p.oid = v_sig::regprocedure;
    if v_oid is null then
      raise exception 'Missing service-only function %', v_sig;
    end if;
    if has_function_privilege('anon', v_oid, 'execute')
       or has_function_privilege('authenticated', v_oid, 'execute') then
      raise exception 'FAIL: % is still executable by tenant roles', v_sig;
    end if;
    if not has_function_privilege('service_role', v_oid, 'execute') then
      raise exception 'FAIL: % lost service_role EXECUTE', v_sig;
    end if;
  end loop;
end $$;

-- >>> 20270101000010_prescription_approval_resolution.sql
-- Forward hardening: resolve the Rx approval trigger conflict.
-- Supplied only; apply to a disposable/cloned staging database, never to live.
--
-- Decision: strict approval wins, hardened with the expiry/status checks from the
-- newer tolerant trigger. The tolerant trg_sales_rx_valid is disabled (definition
-- retained) and one org-scoped table-boundary gate remains on public.sales.
-- Historical Rx already used by a placed sale can be backfilled only through the
-- audited function below; the root/RLS-off approval scripts are retired.

-- ── 1. Retire the tolerant trigger, preserving its definition ─────────────────
do $$
begin
  if exists (
    select 1 from pg_trigger
    where tgrelid = 'public.sales'::regclass
      and tgname = 'trg_sales_rx_valid'
      and not tgisinternal
  ) then
    execute 'alter table public.sales disable trigger trg_sales_rx_valid';
  end if;
end $$;

comment on function public.sales_rx_valid() is
  'DEPRECATED by 20270101000010_prescription_approval_resolution.sql; trg_sales_rx_valid is disabled. Approval is enforced by require_approved_sale_prescription().';

insert into public.audit_log (org_id, table_name, action, new_data)
values (
  null,
  'sales',
  'RX_POLICY_HARDENING',
  jsonb_build_object(
    'migration', '20270101000010_prescription_approval_resolution.sql',
    'authoritative_trigger', 'trg_sales_require_approved_prescription',
    'disabled_trigger', 'trg_sales_rx_valid',
    'rule', 'same-org, active, unexpired, approved by an active authorised reviewer',
    'reason', 'single table-boundary gate covering quotations and orders'
  )
);

-- ── 2. One authoritative sales/Rx gate ───────────────────────────────────────
create or replace function public.require_approved_sale_prescription()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_status text;
  v_valid_till date;
  v_review_status text;
  v_approved_by uuid;
begin
  if new.prescription_id is null then
    return new;
  end if;

  select status, valid_till, review_status, approved_by
    into v_status, v_valid_till, v_review_status, v_approved_by
    from public.prescriptions
   where id = new.prescription_id
     and org_id = new.org_id;

  if not found then
    raise exception 'Prescription is not available to this organisation'
      using errcode = '23503';
  end if;

  if coalesce(v_status, 'active') <> 'active' then
    raise exception 'That prescription is % and cannot be used for a new sale.', v_status;
  end if;

  if v_valid_till is not null and v_valid_till < current_date then
    raise exception 'That prescription expired on %. Renew it before placing a new sale.', v_valid_till;
  end if;

  if v_review_status is distinct from 'approved' or v_approved_by is null then
    raise exception 'An optometrist must approve the prescription before a sale can be created'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
      from public.profiles p
     where p.id = v_approved_by
       and p.org_id = new.org_id
       and p.is_approved
       and coalesce(p.deactivated, false) = false
       and p.role_key in ('owner', 'admin', 'optometrist')
  ) then
    raise exception 'The prescription approval is not held by an active authorised reviewer in this organisation'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sales_require_approved_prescription on public.sales;
create trigger trg_sales_require_approved_prescription
  before insert or update of prescription_id, org_id, kind on public.sales
  for each row execute function public.require_approved_sale_prescription();

comment on function public.require_approved_sale_prescription() is
  'Sole Rx sales gate: same-org, active, unexpired, approved by an active owner/admin/optometrist.';

-- ── 3. Direct writes cannot forge approval ───────────────────────────────────
create or replace function public.guard_prescription_review()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  -- SECURITY DEFINER reviewers and migration owners are trusted; direct PostgREST
  -- writes always run as anon/authenticated and must use set_prescription_review().
  v_trusted boolean := current_user not in ('anon', 'authenticated', 'public');
begin
  if tg_op = 'INSERT' then
    if not v_trusted
       and (new.review_status = 'approved' or new.approved_by is not null) then
      raise exception 'Use set_prescription_review() to approve a prescription'
        using errcode = '42501';
    end if;

    if new.review_status is distinct from 'approved' then
      new.approved_by := null;
      new.approved_at := null;
    end if;

    return new;
  end if;

  -- A clinical edit invalidates an earlier approval.
  if (old.od_sph, old.od_cyl, old.od_axis, old.od_add,
      old.os_sph, old.os_cyl, old.os_axis, old.os_add,
      old.od_va_dist, old.od_va_near, old.os_va_dist, old.os_va_near,
      old.pd_far, old.pd_near, old.valid_till)
     is distinct from
     (new.od_sph, new.od_cyl, new.od_axis, new.od_add,
      new.os_sph, new.os_cyl, new.os_axis, new.os_add,
      new.od_va_dist, new.od_va_near, new.os_va_dist, new.os_va_near,
      new.pd_far, new.pd_near, new.valid_till) then

    new.review_status := 'pending';
    new.approved_by := null;
    new.approved_at := null;

    insert into public.prescription_audit_log
      (org_id, prescription_id, action, old_values, new_values, performed_by, performed_at, reason)
    values
      (new.org_id, new.id, 'corrected', to_jsonb(old), to_jsonb(new), auth.uid(), now(),
       'Clinical values changed; prior approval reset by 20270101000010_prescription_approval_resolution.sql');
  end if;

  if not v_trusted
     and (new.review_status is distinct from old.review_status
          or new.approved_by is distinct from old.approved_by
          or new.approved_at is distinct from old.approved_at) then
    raise exception 'Use set_prescription_review() to change prescription approval'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_prescriptions_guard_review on public.prescriptions;
create trigger trg_prescriptions_guard_review
  before insert or update on public.prescriptions
  for each row execute function public.guard_prescription_review();

-- ── 4. Audited approval RPC for the ERP UI ───────────────────────────────────
create or replace function public.set_prescription_review(
  p_prescription_id uuid,
  p_decision text,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prescription public.prescriptions%rowtype;
  v_actor uuid := auth.uid();
  v_role text;
  v_status text;
  v_action text;
begin
  if p_decision not in ('approve', 'reapprove', 'reject', 'request_correction') then
    raise exception 'Unknown prescription review decision: %', p_decision;
  end if;

  select * into v_prescription
    from public.prescriptions
   where id = p_prescription_id
   for update;

  if not found or v_prescription.org_id is distinct from public.current_org() then
    raise exception 'Prescription is not available to this organisation';
  end if;

  select role_key into v_role
    from public.profiles
   where id = v_actor
     and org_id = v_prescription.org_id
     and is_approved
     and coalesce(deactivated, false) = false;

  if coalesce(v_role, '') not in ('owner', 'admin', 'optometrist') then
    raise exception 'Only an approved owner, admin or optometrist can review prescriptions'
      using errcode = '42501';
  end if;

  v_status := case
    when p_decision in ('approve', 'reapprove') then 'approved'
    when p_decision = 'reject' then 'rejected'
    else 'correction_requested'
  end;
  v_action := case
    when p_decision = 'request_correction' then 'corrected'
    else v_status
  end;

  update public.prescriptions
     set review_status = v_status,
         approved_by = case when v_status = 'approved' then v_actor else null end,
         approved_at = case when v_status = 'approved' then now() else null end
   where id = p_prescription_id;

  insert into public.prescription_audit_log
    (org_id, prescription_id, action, old_values, new_values, performed_by, performed_at, reason)
  select v_prescription.org_id, v_prescription.id, v_action,
         to_jsonb(v_prescription),
         to_jsonb(p),
         v_actor, now(), nullif(btrim(coalesce(p_reason, '')), '')
    from public.prescriptions p
   where p.id = p_prescription_id;

  insert into public.audit_log
    (org_id, user_id, table_name, row_id, action, old_data, new_data)
  select v_prescription.org_id, v_actor, 'prescriptions', v_prescription.id,
         'RX_REVIEW_' || upper(p_decision),
         to_jsonb(v_prescription),
         to_jsonb(p)
    from public.prescriptions p
   where p.id = p_prescription_id;

  return jsonb_build_object('id', v_prescription.id, 'review_status', v_status);
end;
$$;

revoke all on function public.set_prescription_review(uuid, text, text) from public, anon;
grant execute on function public.set_prescription_review(uuid, text, text) to authenticated, service_role;

comment on function public.set_prescription_review(uuid, text, text) is
  'Owner/admin/optometrist approval transition with prescription and audit-log entries.';

-- ── 5. Conservative, auditable historical backfill ───────────────────────────
-- Run once in staging as migration owner/service role with an actor map such as
-- '{"<org-uuid>":"<approved same-org reviewer-uuid>"}' and a written reason.
-- It only touches active, unexpired prescriptions that were already attached to
-- a placed sale. Never-used pending, rejected, corrected and expired Rx stay put.
create or replace function public.backfill_legacy_prescription_approvals(
  p_actor_map jsonb,
  p_reason text
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rx public.prescriptions%rowtype;
  v_actor uuid;
  v_codes text;
  v_new jsonb;
  v_count int := 0;
begin
  if coalesce(btrim(coalesce(p_reason, '')), '') = '' then
    raise exception 'A written reason is required for the Rx approval backfill';
  end if;

  for v_rx in
    select p.*
      from public.prescriptions p
     where p.status = 'active'
       and (p.review_status is distinct from 'approved' or p.approved_by is null)
       and (p.valid_till is null or p.valid_till >= current_date)
       and exists (select 1 from public.sales s where s.prescription_id = p.id)
     order by p.org_id, p.rx_code
     for update of p
  loop
    v_actor := nullif(p_actor_map ->> v_rx.org_id::text, '')::uuid;

    if v_actor is null then
      raise exception 'No approver mapped for organisation %', v_rx.org_id;
    end if;

    if not exists (
      select 1
        from public.profiles pr
       where pr.id = v_actor
         and pr.org_id = v_rx.org_id
         and pr.is_approved
         and coalesce(pr.deactivated, false) = false
         and pr.role_key in ('owner', 'admin', 'optometrist')
    ) then
      raise exception 'Mapped approver % is not an active authorised reviewer for organisation %', v_actor, v_rx.org_id;
    end if;

    select string_agg(s.code, ', ' order by s.code) into v_codes
      from public.sales s
     where s.prescription_id = v_rx.id;

    update public.prescriptions
       set review_status = 'approved',
           approved_by = v_actor,
           approved_at = now()
     where id = v_rx.id
    returning to_jsonb(prescriptions) into v_new;

    insert into public.prescription_audit_log
      (org_id, prescription_id, action, old_values, new_values, performed_by, performed_at, reason)
    values
      (v_rx.org_id, v_rx.id, 'approved', to_jsonb(v_rx), v_new, v_actor, now(),
       p_reason || '; legacy Rx already used by sale ' || coalesce(v_codes, 'unknown'));

    insert into public.audit_log
      (org_id, user_id, table_name, row_id, action, old_data, new_data)
    values
      (v_rx.org_id, v_actor, 'prescriptions', v_rx.id,
       'RX_LEGACY_BACKFILL_APPROVED', to_jsonb(v_rx), v_new);

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.backfill_legacy_prescription_approvals(jsonb, text)
  from public, anon, authenticated;
grant execute on function public.backfill_legacy_prescription_approvals(jsonb, text)
  to service_role;

comment on function public.backfill_legacy_prescription_approvals(jsonb, text) is
  'One-shot audited legacy Rx approval backfill; service-role/migration owner only.';

-- ── 6. Prescription audit log is append-only ─────────────────────────────────
create or replace function public.prescription_audit_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'prescription_audit_log is append-only';
end;
$$;

drop trigger if exists trg_prescription_audit_immutable on public.prescription_audit_log;
create trigger trg_prescription_audit_immutable
  before update or delete on public.prescription_audit_log
  for each row execute function public.prescription_audit_immutable();

revoke update, delete on public.prescription_audit_log from public, anon, authenticated;

-- >>> 20270101000020_customer_phone_merge.sql
-- Forward hardening: merge the known duplicate customer phone 9000000001.
-- Supplied only. Apply to a disposable/cloned staging database, never to live.
--
-- CUS-0006 is retained as the survivor because it was the original registration
-- (A-01 in docs/PILOT_TEST_WORKBOOK.md); CUS-0007 was created silently by the
-- duplicate-mobile path. The duplicate row is kept for audit history but its
-- phone is cleared to the empty placeholder, which the hardened phone index in
-- 20261207000000_customer_phone_uniqueness.sql deliberately excludes.
--
-- All single-column foreign keys to customers(id) are redirected dynamically so
-- sales, prescriptions, lab orders, notes, loyalty, notifications, document links
-- and patient_customer_id columns follow the survivor. If any redirect would
-- collide with an existing survivor row, the migration aborts with the table and
-- column named; resolve that conflict in staging before continuing.

create table if not exists public.customer_merge_audit (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  survivor_customer_id uuid not null references public.customers(id),
  merged_customer_id uuid not null references public.customers(id),
  survivor_code text not null,
  merged_code text not null,
  phone text not null,
  old_survivor jsonb not null,
  old_merged jsonb not null,
  performed_by uuid,
  performed_at timestamptz not null default now()
);

alter table public.customer_merge_audit enable row level security;

drop policy if exists customer_merge_audit_select on public.customer_merge_audit;
create policy customer_merge_audit_select on public.customer_merge_audit
  for select to authenticated
  using (org_id = public.current_org() and public.is_admin());

grant select on public.customer_merge_audit to authenticated, service_role;

do $$
declare
  v_org uuid;
  v_merge_org uuid;
  v_survivor uuid;
  v_duplicate uuid;
  v_customer_attnum smallint;
  r record;
  v_sql text;
  v_match_count int;
begin
  select org_id into v_org
    from public.customers
   where customer_code = 'CUS-0006' and phone = '9000000001';

  select org_id into v_merge_org
    from public.customers
   where customer_code = 'CUS-0007' and phone = '9000000001';

  if v_org is null and v_merge_org is null then
    raise notice 'skip: duplicate CUS-0006/CUS-0007 phone 9000000001 not present';
    return;
  end if;

  if v_org is null or v_merge_org is null then
    raise exception 'Only one of CUS-0006/CUS-0007 exists with phone 9000000001; merge needs both rows';
  end if;

  if v_org is distinct from v_merge_org then
    raise exception 'CUS-0006 and CUS-0007 belong to different organisations; refusing merge';
  end if;

  select count(*) into v_match_count
    from public.customers
   where org_id = v_org
     and phone = '9000000001'
     and customer_code in ('CUS-0006', 'CUS-0007');

  if v_match_count <> 2 then
    raise exception 'Expected exactly two duplicate customers, found %', v_match_count;
  end if;

  select attnum into v_customer_attnum
    from pg_attribute
   where attrelid = 'public.customers'::regclass
     and attname = 'id'
     and not attisdropped;

  select id into v_survivor
    from public.customers
   where org_id = v_org and customer_code = 'CUS-0006' and phone = '9000000001';

  select id into v_duplicate
    from public.customers
   where org_id = v_org and customer_code = 'CUS-0007' and phone = '9000000001';

  insert into public.customer_merge_audit
    (org_id, survivor_customer_id, merged_customer_id, survivor_code, merged_code,
     phone, old_survivor, old_merged, performed_by)
  select v_org, v_survivor, v_duplicate, 'CUS-0006', 'CUS-0007', '9000000001',
         to_jsonb(s), to_jsonb(d), auth.uid()
    from public.customers s, public.customers d
   where s.id = v_survivor and d.id = v_duplicate;

  for r in
    select distinct n.nspname, c.relname, a.attname
      from pg_constraint c
      join pg_class cl on cl.oid = c.conrelid
      join pg_namespace n on n.oid = cl.relnamespace
      join lateral unnest(c.conkey) with ordinality as k(attnum, ord) on true
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
     where c.contype = 'f'
       and c.confrelid = 'public.customers'::regclass
       and c.confkey = array[v_customer_attnum]::smallint[]
       and array_length(c.conkey, 1) = 1
       and k.ord = 1
       and c.conrelid <> 'public.customers'::regclass
  loop
    v_sql := format(
      'update %I.%I set %I = $1 where %I = $2 and %I is distinct from $1',
      r.nspname, r.relname, r.attname, r.attname, r.attname);

    begin
      execute v_sql using v_survivor, v_duplicate;
    exception when unique_violation then
      raise exception 'Customer merge blocked by a unique constraint on %.%.% -- resolve in staging and rerun',
        r.nspname, r.relname, r.attname;
    end;
  end loop;

  -- Self-reference: customers.referred_by_customer.
  update public.customers
     set referred_by_customer = v_survivor
   where referred_by_customer = v_duplicate;

  -- Keep the old row for audit history, but remove it from the active phone
  -- uniqueness domain and make its merged status explicit.
  update public.customers
     set phone = '',
         status = 'merged',
         notes = left(
           coalesce(notes, '') ||
           E'\nMerged into CUS-0006 by 20270101000020_customer_phone_merge.sql', 500)
   where id = v_duplicate;

  if exists (
    select 1
      from public.customers
     where org_id = v_org and phone = '9000000001'
     group by phone
    having count(*) > 1
  ) then
    raise exception 'Duplicate phone 9000000001 still exists after merge';
  end if;

  raise notice 'merged CUS-0007 into CUS-0006 for org %', v_org;
end $$;

-- Keep the hardened phone index authoritative after the merge. Rebuilding it
-- also proves no other active duplicate phone remains in the database.
drop index if exists public.customers_phone_unique;
create unique index customers_phone_unique
  on public.customers (org_id, phone)
 where phone is not null and phone <> '';

-- >>> 20270101000030_next_code_org_guard.sql
-- Phase 0 hardening: direct organisation binding for next_code().
-- Forward migration only; supplied for staging, never applied to live.
--
-- effective_setting() already rejects a cross-org read, but next_code() is a
-- SECURITY DEFINER, authenticated-callable counter writer. Defence in depth
-- requires the function itself to bind p_org to the session before it touches
-- public.counters, and to reject malformed sequence keys/prefixes.

create or replace function public.next_code(p_org uuid, p_key text, p_prefix text) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session_org uuid := public.current_org();
  v_call_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  n int;
  v_prefixes jsonb;
  v_prefix text;
begin
  -- Authenticated callers may only advance their own org's counters. Service
  -- role (storefront) and migration/superuser sessions pass an explicit org.
  if v_session_org is not null then
    if p_org is distinct from v_session_org then
      raise exception 'Organisation mismatch for code sequence %', p_key;
    end if;
  elsif v_call_role <> 'service_role' and session_user <> 'postgres' then
    raise exception 'No organisation context for code sequence %', p_key;
  end if;

  if p_org is null then
    raise exception 'Organisation is required for code sequence %', p_key;
  end if;
  if p_key is null or p_key !~ '^[a-z0-9_.-]{1,80}$' then
    raise exception 'Invalid code sequence key';
  end if;
  if p_prefix is null or char_length(p_prefix) > 16 then
    raise exception 'Invalid code prefix';
  end if;

  v_prefixes := public.effective_setting(p_org, 'numbering.code_prefixes');

  if jsonb_typeof(v_prefixes) = 'object' then
    v_prefix := nullif(v_prefixes ->> p_key, '');
  end if;

  -- Final belt-and-braces fallback for databases where the catalog row was not
  -- seeded: the helper already handles the normal canonical/legacy mapping.
  if v_prefix is null then
    select case when jsonb_typeof(value) = 'object' then nullif(value ->> p_key, '') end
      into v_prefix
      from public.org_settings
     where org_id = p_org and key = 'code_prefixes';
  end if;

  v_prefix := coalesce(v_prefix, p_prefix);
  insert into counters(org_id, key, value) values (p_org, p_key, 1)
  on conflict (org_id, key) do update set value = counters.value + 1 returning value into n;
  return v_prefix || lpad(n::text, 4, '0');
end $$;

revoke all on function public.next_code(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.next_code(uuid, text, text) to authenticated, service_role;

comment on function public.next_code(uuid, text, text) is
  'Sequential document code generator bound to the caller organisation, using validated numbering.code_prefixes.';

-- Fail the migration if a later migration reopens or de-hardens the function.
do $$
begin
  if not (select prosecdef from pg_proc where oid = 'public.next_code(uuid, text, text)'::regprocedure) then
    raise exception 'FAIL: next_code(uuid, text, text) is not SECURITY DEFINER';
  end if;
  if has_function_privilege('anon', 'public.next_code(uuid, text, text)'::regprocedure, 'execute') then
    raise exception 'FAIL: next_code is executable by anon';
  end if;
  if not has_function_privilege('service_role', 'public.next_code(uuid, text, text)'::regprocedure, 'execute') then
    raise exception 'FAIL: next_code lost service_role EXECUTE';
  end if;
end $$;

-- >>> 20270102000000_storefront_checkout_compat.sql
-- Storefront checkout compatibility: DB-driven choose-lens choices + a
-- place_sale writer that accepts service-role storefront orders and Rx
-- snapshots. Forward-only; this file is intentionally separate from the
-- concurrent settings/prescriptions migration stream.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Website Studio: choose-lens usage cards
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_lens_usage (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null default public.current_org() references public.organizations(id),
  code           text not null,
  label          text not null,
  description    text not null default '',
  icon           text not null default '👓',
  requires_rx    boolean not null default true,
  requires_add   boolean not null default false,
  default_design text,
  display_order  integer not null default 0,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (org_id, code)
);

create index if not exists website_lens_usage_order_idx
  on public.website_lens_usage (org_id, is_active, display_order);

alter table public.website_lens_usage enable row level security;

drop policy if exists website_lens_usage_public_read on public.website_lens_usage;
drop policy if exists website_lens_usage_staff_read on public.website_lens_usage;
drop policy if exists website_lens_usage_insert on public.website_lens_usage;
drop policy if exists website_lens_usage_update on public.website_lens_usage;
drop policy if exists website_lens_usage_delete on public.website_lens_usage;

create policy website_lens_usage_public_read on public.website_lens_usage
  for select to anon, authenticated
  using (is_active and org_id = public.request_org());
create policy website_lens_usage_staff_read on public.website_lens_usage
  for select to authenticated using (org_id = public.current_org());
create policy website_lens_usage_insert on public.website_lens_usage
  for insert to authenticated
  with check (org_id = public.current_org() and public.is_admin());
create policy website_lens_usage_update on public.website_lens_usage
  for update to authenticated
  using (org_id = public.current_org() and public.is_admin())
  with check (org_id = public.current_org());
create policy website_lens_usage_delete on public.website_lens_usage
  for delete to authenticated
  using (org_id = public.current_org() and public.is_admin());

-- Seed function is reused for existing tenants and for tenants created later.
create or replace function public.seed_website_lens_usage(p_org uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_org is null then return; end if;
  insert into public.website_lens_usage
    (org_id, code, label, description, icon, requires_rx, requires_add, default_design, display_order)
  select p_org, v.code, v.label, v.description, v.icon, v.requires_rx, v.requires_add, v.default_design, v.ord
  from (values
    ('recommend',   'Not sure? We''ll recommend one', 'Enter your Rx and we''ll match it.', '✨', true,  false, null::text, 1),
    ('single',      'Single Vision',                  'Corrects for one distance (near or far). No ADD power needed.', '👓', true, false, 'single_vision', 2),
    ('progressive', 'Progressives (No Line)',         'Seamless vision across all distances. ADD power required.', '🔭', true, true, 'progressive', 3),
    ('reading',     'Readers',                        'Near vision for close-up tasks. ADD power required.', '📖', true, true, 'reading', 4),
    ('bifocal',     'Bifocal (Visible Line)',         'Near and distance with a visible line. ADD power required.', '◑', true, true, 'bifocal', 5),
    ('non_rx',      'Non-prescription',               'Style and protection. No prescription needed.', '🕶️', false, false, 'non_prescription', 6)
  ) v(code, label, description, icon, requires_rx, requires_add, default_design, ord)
  on conflict (org_id, code) do nothing;
end $$;

revoke all on function public.seed_website_lens_usage(uuid) from public, anon, authenticated;
grant execute on function public.seed_website_lens_usage(uuid) to service_role;

do $$
declare r record;
begin
  for r in select id from public.organizations loop
    perform public.seed_website_lens_usage(r.id);
  end loop;
end $$;

create or replace function public.seed_org_website_lens_usage()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.seed_website_lens_usage(new.id);
  return new;
end $$;

drop trigger if exists org_website_lens_usage_seed on public.organizations;
create trigger org_website_lens_usage_seed
  after insert on public.organizations
  for each row execute function public.seed_org_website_lens_usage();

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. place_sale: storefront org, Rx snapshot, ADD-aware lab orders, coupon use
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.place_sale(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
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
      status, notes, gst_applied, supply_type, state_of_supply, recipient_gstin, valid_until, idempotency_key)
    values (v_org, v_branch, v_kind, v_cust, v_rx_id, v_rx, v_qid, 'draft', nullif(p->>'notes', ''),
      v_gst, v_supply_type, v_state_of_supply, v_recipient_gstin,
      case when v_kind = 'quotation' then coalesce((p->>'valid_until')::date, current_date + v_quote_days) end,
      v_idem)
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
end $$;

revoke all on function public.place_sale(jsonb) from public, anon;
grant execute on function public.place_sale(jsonb) to authenticated, service_role;

comment on function public.place_sale(jsonb) is
  'Sales writer bound to the session or service-supplied org; supports storefront Rx snapshots, ADD-aware lab orders and coupon redemption.';

-- >>> 20270103000000_place_sale_service_org.sql
-- Forward repair: some databases recorded 20270102000000 as applied while
-- still carrying a pre-storefront place_sale body that derives org only from
-- public.current_org(). That returns NULL for the storefront service-role call
-- and raises "Only approved staff can create sales".
--
-- Re-applies the channel-aware writer from 20261128010000 (which already has
-- the service-org fallback) plus the grants/comment from 20270102000000, so
-- website orders keep sales.channel = 'storefront'.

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

revoke all on function public.place_sale(jsonb) from public, anon;
grant execute on function public.place_sale(jsonb) to authenticated, service_role;

comment on function public.place_sale(jsonb) is
  'Sales writer bound to the session or service-supplied org; supports storefront Rx snapshots, ADD-aware lab orders and coupon redemption.';

-- >>> 20270105000000_backfill_sale_events.sql
-- Customer order timelines were empty for sales created before the
-- sale_events trigger existed. Backfill a minimal, idempotent history so the
-- "View timeline" page has something real to show. Existing trigger-written
-- events are never duplicated.

-- 1. Initial "order placed" event for sales with no history at all.
insert into public.sale_events (org_id, sale_id, from_status, to_status, note, at)
select s.org_id,
       s.id,
       null,
       'draft',
       case when s.kind = 'quotation' then 'Quotation created' else 'Order placed' end,
       s.created_at
from public.sales s
where s.status is not null
  and not exists (
    select 1 from public.sale_events e where e.sale_id = s.id
  );

-- 2. Current-status transition for orders that advanced before the trigger
--    was installed (terminal states are handled separately below).
insert into public.sale_events (org_id, sale_id, from_status, to_status, note, at)
select s.org_id,
       s.id,
       'draft',
       s.status,
       null,
       coalesce(s.updated_at, s.created_at)
from public.sales s
where s.status is not null
  and s.status not in ('draft', 'cancelled', 'rejected')
  and not exists (
    select 1 from public.sale_events e
    where e.sale_id = s.id and e.to_status = s.status
  );

-- 3. Terminal transition, linked from the last known status.
insert into public.sale_events (org_id, sale_id, from_status, to_status, note, at)
select s.org_id,
       s.id,
       (
         select e.to_status
         from public.sale_events e
         where e.sale_id = s.id
         order by e.at desc, e.id desc
         limit 1
       ),
       s.status,
       null,
       coalesce(s.updated_at, s.created_at)
from public.sales s
where s.status in ('cancelled', 'rejected')
  and not exists (
    select 1 from public.sale_events e
    where e.sale_id = s.id and e.to_status = s.status
  );
