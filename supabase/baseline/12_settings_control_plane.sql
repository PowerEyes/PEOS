-- PowerOS module 12_settings_control_plane: Settings control plane: definitions catalog, effective settings, write rules, hardening
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 20261229000000_settings_control_plane.sql, 20261230000000_settings_hardening.sql, 20261231000000_phase2_effective_settings.sql, 20270104000000_service_role_context_fix.sql

-- >>> 20261229000000_settings_control_plane.sql
-- Phase 1 of the settings control plane: a catalog of every known setting,
-- org/branch/user value stores, change requests, a validation helper, and
-- read-only history/public projections. This migration is behaviour-neutral:
-- existing readers (org_settings, organizations, branches, crm_settings, ...)
-- keep working exactly as before. Nothing here rewrites existing values.

-- ── 1. Catalog ────────────────────────────────────────────────────────────────
create table if not exists public.setting_definitions (
  key                  text primary key,
  legacy_key           text,
  module               text not null,
  section              text not null,
  label                text not null,
  description          text,
  scope                text not null check (scope in ('platform','org','branch','user')),
  value_type           text not null check (value_type in ('boolean','number','string','enum','json','secret')),
  default_value        jsonb not null,
  json_schema          jsonb not null default '{}'::jsonb,
  allowed_values       jsonb,
  is_public            boolean not null default false,
  is_secret            boolean not null default false,
  requires_approval    boolean not null default false,
  affects_transactions boolean not null default false,
  snapshot_policy      text not null default 'none' check (snapshot_policy in ('none','order','invoice','quote')),
  write_role           text check (write_role in ('owner','admin','manager')),
  write_permission     text,
  revalidate_paths     text[] not null default '{}',
  storage_ref          text,
  sort_order           int not null default 0,
  version              int not null default 1,
  deprecated           boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint setting_definitions_public_not_secret check (not (is_public and is_secret)),
  constraint setting_definitions_legacy_key_uq unique (legacy_key)
);

create table if not exists public.branch_settings (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  branch_id  uuid not null references public.branches(id) on delete cascade,
  key        text not null references public.setting_definitions(key) on update cascade,
  value      jsonb not null,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (org_id, branch_id, key)
);

create table if not exists public.user_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  org_id  uuid not null references public.organizations(id) on delete cascade,
  key     text not null references public.setting_definitions(key) on update cascade,
  value   jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, org_id, key)
);

create table if not exists public.setting_change_requests (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  key            text not null references public.setting_definitions(key) on update cascade,
  proposed_value jsonb not null,
  requested_by   uuid not null references auth.users(id),
  approved_by    uuid references auth.users(id),
  status         text not null check (status in ('pending','approved','rejected','applied')),
  reason         text,
  effective_at   timestamptz,
  created_at     timestamptz not null default now(),
  decided_at     timestamptz
);

-- ── 2. Seed the catalog with every setting that exists today ─────────────────
-- allowed_values is only used for enums. storage_ref points at legacy homes
-- without moving any data; the resolver can read them while Phase 2 migrates.
insert into public.setting_definitions (
  key, legacy_key, module, section, label, scope, value_type,
  default_value, allowed_values, is_public, is_secret, write_role,
  affects_transactions, snapshot_policy, requires_approval, storage_ref, sort_order
) values
  ('tax.gst_enabled', 'gst_enabled', 'tax', 'tax', 'GST enabled', 'org', 'boolean',
   'true'::jsonb, null, false, false, 'owner', true, 'order', true, null, 10),
  ('tax.gstin', 'gstin', 'tax', 'tax', 'GSTIN', 'org', 'string',
   '""'::jsonb, null, false, false, 'owner', true, 'invoice', true, null, 20),
  ('tax.default_supply_type', 'default_supply_type', 'tax', 'tax', 'Default supply type', 'org', 'enum',
   '"intrastate"'::jsonb, array['intrastate','interstate']::jsonb, false, false, 'owner', true, 'order', false, null, 30),
  ('tax.default_state_of_supply', 'default_state_of_supply', 'tax', 'tax', 'Default state of supply', 'org', 'string',
   '"Tamil Nadu"'::jsonb, null, false, false, 'owner', true, 'order', false, null, 40),
  ('tax.invoice_footer', 'invoice_footer', 'tax', 'tax', 'Invoice footer', 'org', 'string',
   '""'::jsonb, null, false, false, 'admin', true, 'invoice', false, null, 50),
  ('sales.max_discount_pct', 'max_staff_discount_pct', 'sales', 'sales', 'Maximum staff discount %', 'org', 'number',
   '10'::jsonb, null, false, false, 'owner', true, 'order', false, null, 60),
  ('sales.quote_valid_days', 'quotation_valid_days', 'sales', 'sales', 'Quotation valid days', 'org', 'number',
   '14'::jsonb, null, false, false, 'admin', true, 'quote', false, null, 70),
  ('lab.lead_days', 'lab_lead_days', 'workshop', 'sales', 'Lab lead days', 'org', 'number',
   '5'::jsonb, null, false, false, 'admin', true, 'order', false, null, 80),
  ('numbering.code_prefixes', 'code_prefixes', 'numbering', 'prefixes', 'Document code prefixes', 'org', 'json',
   '{}'::jsonb, null, false, false, 'owner', true, 'order', true, null, 90),
  ('website.whatsapp_number', 'whatsapp_number', 'website', 'website', 'Public WhatsApp number', 'org', 'string',
   '""'::jsonb, null, true, false, 'admin', false, 'none', false, null, 100),
  ('website.instagram', 'instagram', 'website', 'website', 'Instagram handle', 'org', 'string',
   '""'::jsonb, null, true, false, 'admin', false, 'none', false, null, 110),
  ('website.analytics_id', 'analytics_id', 'website', 'website', 'Analytics ID', 'org', 'string',
   '""'::jsonb, null, true, false, 'admin', false, 'none', false, null, 120),
  ('customers.default_city', 'default_city', 'customers', 'business', 'Default city', 'org', 'string',
   '""'::jsonb, null, false, false, 'admin', false, 'none', false, null, 130),
  ('customers.default_state', 'default_state', 'customers', 'business', 'Default state', 'org', 'string',
   '""'::jsonb, null, false, false, 'admin', false, 'none', false, null, 140),
  ('customers.default_pincode', 'default_pincode', 'customers', 'business', 'Default pincode', 'org', 'string',
   '""'::jsonb, null, false, false, 'admin', false, 'none', false, null, 150),
  ('system.home_state_code', 'home_state_code', 'system', 'tax', 'Home state code', 'org', 'string',
   '""'::jsonb, null, false, false, 'owner', true, 'invoice', true, null, 160),
  ('system.go_live', 'go_live', 'system', 'business', 'Go-live timestamp', 'org', 'string',
   '""'::jsonb, null, false, false, 'owner', false, 'none', true, null, 170),

  ('business.legal_name', null, 'business', 'business', 'Legal name', 'org', 'string',
   '""'::jsonb, null, false, false, 'admin', false, 'none', false, 'organizations.legal_name', 180),
  ('business.business_email', null, 'business', 'business', 'Business email', 'org', 'string',
   '""'::jsonb, null, false, false, 'admin', false, 'none', false, 'organizations.business_email', 190),
  ('business.business_phone', null, 'business', 'business', 'Business phone', 'org', 'string',
   '""'::jsonb, null, false, false, 'admin', false, 'none', false, 'organizations.business_phone', 200),
  ('business.billing_address', null, 'business', 'business', 'Billing address', 'org', 'string',
   '""'::jsonb, null, false, false, 'admin', false, 'none', false, 'organizations.billing_address', 210),
  ('business.timezone', null, 'business', 'business', 'Timezone', 'org', 'string',
   '"Asia/Kolkata"'::jsonb, null, false, false, 'admin', false, 'none', false, 'organizations.timezone', 220),
  ('business.currency', null, 'business', 'business', 'Currency', 'org', 'enum',
   '"INR"'::jsonb, array['INR']::jsonb, false, false, 'owner', true, 'invoice', true, 'organizations.currency', 230),
  ('business.financial_year_start_month', null, 'finance', 'tax', 'Financial year start month', 'org', 'number',
   '4'::jsonb, null, false, false, 'owner', true, 'invoice', true, 'organizations.financial_year_start_month', 240),

  ('branches.legal_name', null, 'branches', 'business', 'Branch legal name', 'branch', 'string',
   '""'::jsonb, null, false, false, 'manager', false, 'none', false, 'branches.legal_name', 250),
  ('branches.gstin', null, 'branches', 'tax', 'Branch GSTIN', 'branch', 'string',
   '""'::jsonb, null, false, false, 'owner', true, 'invoice', true, 'branches.gstin', 260),
  ('branches.timezone', null, 'branches', 'business', 'Branch timezone', 'branch', 'string',
   '"Asia/Kolkata"'::jsonb, null, false, false, 'manager', false, 'none', false, 'branches.timezone', 270),
  ('branches.opening_hours', null, 'branches', 'business', 'Opening hours', 'branch', 'json',
   '{}'::jsonb, null, false, false, 'manager', false, 'none', false, 'branches.opening_hours', 280),
  ('branches.invoice_terms', null, 'branches', 'tax', 'Invoice terms', 'branch', 'string',
   '""'::jsonb, null, false, false, 'admin', true, 'invoice', false, 'branches.invoice_terms', 290),
  ('branches.is_default_pickup', null, 'branches', 'business', 'Default pickup branch', 'branch', 'boolean',
   'false'::jsonb, null, false, false, 'owner', false, 'none', true, 'branches.is_default_pickup', 300),
  ('branches.is_active', null, 'branches', 'business', 'Branch active', 'branch', 'boolean',
   'true'::jsonb, null, false, false, 'owner', false, 'none', true, 'branches.is_active', 310),

  ('crm.rx_reminder_enabled', null, 'crm', 'loyalty', 'Rx reminders enabled', 'org', 'boolean',
   'false'::jsonb, null, false, false, 'admin', false, 'none', false, 'crm_settings.rx_reminder_enabled', 320),
  ('crm.rx_reminder_days_before', null, 'crm', 'loyalty', 'Rx reminder lead days', 'org', 'number',
   '30'::jsonb, null, false, false, 'admin', false, 'none', false, 'crm_settings.rx_reminder_days_before', 330),
  ('crm.birthday_enabled', null, 'crm', 'loyalty', 'Birthday greetings enabled', 'org', 'boolean',
   'false'::jsonb, null, false, false, 'admin', false, 'none', false, 'crm_settings.birthday_enabled', 340),
  ('crm.birthday_coupon_pct', null, 'crm', 'loyalty', 'Birthday coupon %', 'org', 'number',
   '10'::jsonb, null, false, false, 'admin', false, 'none', false, 'crm_settings.birthday_coupon_pct', 350),
  ('crm.order_updates_enabled', null, 'crm', 'loyalty', 'Order update messages', 'org', 'boolean',
   'true'::jsonb, null, false, false, 'admin', false, 'none', false, 'crm_settings.order_updates_enabled', 360),
  ('crm.cart_recovery_enabled', null, 'crm', 'loyalty', 'Cart recovery enabled', 'org', 'boolean',
   'false'::jsonb, null, false, false, 'admin', false, 'none', false, 'crm_settings.cart_recovery_enabled', 370),
  ('crm.cart_recovery_hours', null, 'crm', 'loyalty', 'Cart recovery delay hours', 'org', 'number',
   '4'::jsonb, null, false, false, 'admin', false, 'none', false, 'crm_settings.cart_recovery_hours', 380),
  ('crm.wa_provider', null, 'crm', 'loyalty', 'WhatsApp provider', 'org', 'string',
   '"wa.me"'::jsonb, null, false, false, 'admin', false, 'none', false, 'crm_settings.wa_provider', 390),
  ('loyalty.earn_rate', null, 'loyalty', 'loyalty', 'Loyalty earn rate', 'org', 'number',
   '10'::jsonb, null, false, false, 'admin', true, 'order', false, 'loyalty_rules.earn_rate', 400),

  ('integrations.razorpay_key_id', null, 'integrations', 'integrations', 'Razorpay key ID', 'org', 'secret',
   '""'::jsonb, null, false, true, 'owner', false, 'none', true, null, 410),
  ('integrations.razorpay_key_secret', null, 'integrations', 'integrations', 'Razorpay key secret', 'org', 'secret',
   '""'::jsonb, null, false, true, 'owner', false, 'none', true, null, 420),
  ('integrations.razorpay_webhook_secret', null, 'integrations', 'integrations', 'Razorpay webhook secret', 'org', 'secret',
   '""'::jsonb, null, false, true, 'owner', false, 'none', true, null, 430),
  ('integrations.ocr_service_token', null, 'integrations', 'integrations', 'OCR service token', 'org', 'secret',
   '""'::jsonb, null, false, true, 'owner', false, 'none', true, null, 440)
on conflict (key) do update set
  legacy_key = excluded.legacy_key,
  module = excluded.module,
  section = excluded.section,
  label = excluded.label,
  scope = excluded.scope,
  value_type = excluded.value_type,
  default_value = excluded.default_value,
  allowed_values = excluded.allowed_values,
  is_public = excluded.is_public,
  is_secret = excluded.is_secret,
  write_role = excluded.write_role,
  affects_transactions = excluded.affects_transactions,
  snapshot_policy = excluded.snapshot_policy,
  requires_approval = excluded.requires_approval,
  storage_ref = excluded.storage_ref,
  sort_order = excluded.sort_order,
  updated_at = now();

-- Module toggles are catalogued now but are not enforced in Phase 1.
insert into public.setting_definitions (
  key, module, section, label, scope, value_type, default_value,
  write_role, requires_approval, sort_order
)
select 'module.' || m.key, 'modules', 'modules', 'Enable ' || m.label, 'org', 'boolean',
       'true'::jsonb, 'owner', true, 500 + m.ord
from (
  values
    (1, 'platform'), (2, 'business'), (3, 'branches'), (4, 'tax'), (5, 'numbering'),
    (6, 'customers'), (7, 'crm'), (8, 'appointments'), (9, 'prescriptions'),
    (10, 'sales'), (11, 'inventory'), (12, 'purchases'), (13, 'workshop'),
    (14, 'repairs'), (15, 'finance'), (16, 'staff'), (17, 'payroll'),
    (18, 'website'), (19, 'storefront'), (20, 'integrations'), (21, 'system')
) as m(ord, key)
on conflict (key) do update set
  label = excluded.label,
  write_role = excluded.write_role,
  requires_approval = excluded.requires_approval,
  sort_order = excluded.sort_order,
  updated_at = now();

-- ── 3. Validation helper (no writes are blocked by it in Phase 1) ────────────
create or replace function public.validate_setting_value(p_key text, p_value jsonb)
returns boolean language plpgsql stable set search_path = public as $$
declare
  d public.setting_definitions%rowtype;
  v_text text;
begin
  select * into d
    from public.setting_definitions
   where key = p_key or legacy_key = p_key
   limit 1;
  if not found or d.deprecated then return false; end if;

  v_text := case when jsonb_typeof(p_value) = 'string' then p_value #>> '{}' else null end;

  case d.value_type
    when 'boolean' then
      return jsonb_typeof(p_value) = 'boolean' or v_text in ('true','false');
    when 'number' then
      if jsonb_typeof(p_value) = 'number' then return true; end if;
      return coalesce(v_text ~ '^-?[0-9]+(\.[0-9]+)?$', false);
    when 'string', 'secret' then
      return jsonb_typeof(p_value) = 'string';
    when 'enum' then
      return jsonb_typeof(p_value) = 'string'
         and coalesce(d.allowed_values ? v_text, false);
    when 'json' then
      return jsonb_typeof(p_value) in ('object','array');
    else
      return false;
  end case;
end $$;

revoke all on function public.validate_setting_value(text,jsonb) from public, anon;
grant execute on function public.validate_setting_value(text,jsonb) to authenticated, service_role;

-- Single authority check for value writes. RLS still owns tenancy and branch
-- membership; this helper only resolves per-key write_role/write_permission.
-- 'manager' in the catalog corresponds to the stored role_key 'branch_manager'.
create or replace function public.can_write_setting(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  with d as (
    select * from public.setting_definitions
     where key = p_key or legacy_key = p_key
     limit 1
  ), me as (
    select public.current_role_key() as role_key
  )
  select exists (
    select 1 from d, me
     where not d.deprecated
       and (
         case d.write_role
           when 'owner' then me.role_key = 'owner'
           when 'admin' then me.role_key in ('owner','admin')
           when 'manager' then me.role_key in ('owner','admin','branch_manager')
           else false
         end
         or (d.write_permission is not null and public.has_perm(d.write_permission))
       )
  );
$$;

revoke all on function public.can_write_setting(text) from public, anon;
grant execute on function public.can_write_setting(text) to authenticated, service_role;

-- ── 4. Read-only projections ─────────────────────────────────────────────────
-- tenant-aware, public-safe, and impossible to widen by marking a secret public
-- because of the check constraint and the NOT is_secret filter.
create or replace view public.public_storefront_settings
with (security_barrier = true) as
  select s.org_id,
         coalesce(d.key, s.key) as key,
         d.module,
         s.value
    from public.org_settings s
    join public.setting_definitions d
      on d.key = s.key or d.legacy_key = s.key
   where s.org_id = public.request_org()
     and d.is_public
     and not d.is_secret
     and not d.deprecated;

create or replace view public.settings_aliases as
  select key as canonical_key, legacy_key
    from public.setting_definitions
   where legacy_key is not null;

create or replace view public.settings_change_history
with (security_invoker = true) as
  select a.id,
         a.org_id,
         a.user_id,
         coalesce(a.new_data->>'key', a.old_data->>'key') as setting_key,
         a.table_name,
         a.action,
         a.old_data,
         a.new_data,
         a.at
    from public.audit_log a
   where a.org_id = public.current_org()
     and (public.is_admin() or public.has_perm('audit.read'))
     and a.table_name in (
       'org_settings','branch_settings','user_preferences','setting_change_requests',
       'organizations','branches','message_templates','loyalty_rules','crm_settings',
       'org_domains','role_permissions','platform_settings'
     );

-- ── 5. Row level security ────────────────────────────────────────────────────
alter table public.setting_definitions enable row level security;
alter table public.branch_settings enable row level security;
alter table public.user_preferences enable row level security;
alter table public.setting_change_requests enable row level security;

drop policy if exists setting_definitions_read on public.setting_definitions;
create policy setting_definitions_read on public.setting_definitions for select
using (
  auth.uid() is not null
  and exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and p.is_approved
       and coalesce(p.deactivated, false) = false
  )
);

drop policy if exists branch_settings_read on public.branch_settings;
create policy branch_settings_read on public.branch_settings for select
using (
  org_id = public.current_org()
  and exists (
    select 1 from public.branches b
     where b.id = branch_id and b.org_id = branch_settings.org_id
  )
);

drop policy if exists branch_settings_write on public.branch_settings;
create policy branch_settings_write on public.branch_settings
for insert to authenticated
with check (
  org_id = public.current_org()
  and exists (
    select 1 from public.branches b
     where b.id = branch_id and b.org_id = branch_settings.org_id
  )
  and public.can_write_setting(branch_settings.key)
  and exists (
    select 1 from public.setting_definitions d
     where d.key = branch_settings.key and d.scope = 'branch'
  )
);

drop policy if exists branch_settings_update on public.branch_settings;
create policy branch_settings_update on public.branch_settings for update to authenticated
using (
  org_id = public.current_org()
  and exists (
    select 1 from public.branches b
     where b.id = branch_id and b.org_id = branch_settings.org_id
  )
  and public.can_write_setting(branch_settings.key)
)
with check (
  org_id = public.current_org()
  and exists (
    select 1 from public.branches b
     where b.id = branch_id and b.org_id = branch_settings.org_id
  )
  and public.can_write_setting(branch_settings.key)
);

drop policy if exists branch_settings_delete on public.branch_settings;
create policy branch_settings_delete on public.branch_settings for delete to authenticated
using (
  org_id = public.current_org()
  and public.can_write_setting(branch_settings.key)
);

drop policy if exists user_preferences_all on public.user_preferences;
create policy user_preferences_all on public.user_preferences for all to authenticated
using (user_id = auth.uid() and org_id = public.current_org())
with check (user_id = auth.uid() and org_id = public.current_org());

drop policy if exists setting_change_requests_read on public.setting_change_requests;
create policy setting_change_requests_read on public.setting_change_requests for select to authenticated
using (org_id = public.current_org());

drop policy if exists setting_change_requests_insert on public.setting_change_requests;
create policy setting_change_requests_insert on public.setting_change_requests for insert to authenticated
with check (org_id = public.current_org() and requested_by = auth.uid());

drop policy if exists setting_change_requests_decide on public.setting_change_requests;
create policy setting_change_requests_decide on public.setting_change_requests for update to authenticated
using (org_id = public.current_org() and public.is_admin())
with check (org_id = public.current_org() and public.is_admin());

-- ── 6. Audit triggers for the new value stores ──────────────────────────────
drop trigger if exists trg_branch_settings_audit on public.branch_settings;
create trigger trg_branch_settings_audit
after insert or update or delete on public.branch_settings
for each row execute function public.audit_settings_change();

drop trigger if exists trg_user_preferences_audit on public.user_preferences;
create trigger trg_user_preferences_audit
after insert or update or delete on public.user_preferences
for each row execute function public.audit_settings_change();

drop trigger if exists trg_setting_change_requests_audit on public.setting_change_requests;
create trigger trg_setting_change_requests_audit
after insert or update or delete on public.setting_change_requests
for each row execute function public.audit_settings_change();

-- ── 7. Grants ────────────────────────────────────────────────────────────────
revoke all on public.setting_definitions from anon, authenticated;
revoke all on public.branch_settings from anon, authenticated;
revoke all on public.user_preferences from anon, authenticated;
revoke all on public.setting_change_requests from anon, authenticated;

grant select on public.setting_definitions to authenticated;
grant select, insert, update, delete on public.branch_settings to authenticated;
grant select, insert, update, delete on public.user_preferences to authenticated;
grant select, insert, update on public.setting_change_requests to authenticated;
grant all on public.setting_definitions to service_role;
grant all on public.branch_settings to service_role;
grant all on public.user_preferences to service_role;
grant all on public.setting_change_requests to service_role;

revoke all on public.public_storefront_settings from public;
grant select on public.public_storefront_settings to anon, authenticated;

revoke all on public.settings_aliases from public;
grant select on public.settings_aliases to authenticated;

revoke all on public.settings_change_history from public;
grant select on public.settings_change_history to authenticated;

comment on table public.setting_definitions is
  'Phase 1 settings catalog. Key metadata, defaults and authority; no runtime behaviour is changed by this table yet.';
comment on view public.public_storefront_settings is
  'Public-safe tenant projection. Secrets are excluded by definition.';

-- >>> 20261230000000_settings_hardening.sql
-- Forward hardening for the settings control plane. Safe to re-run.
-- This does not edit migration history; it supersedes overrides introduced by
-- 20261217000030_roles_audit_consent.sql and 20261222000000_harden_grants.sql.

-- ── 1. Restore the actor on org_settings audit rows ─────────────────────────
-- The earlier replacement wrote org_id/table/action/old/new but omitted user_id,
-- so settings_change_history could show an empty actor. Keep the org_settings
-- table name explicit because this trigger is settings-specific.
create or replace function public.audit_settings_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_org uuid;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  v_org := coalesce((v_new->>'org_id')::uuid, (v_old->>'org_id')::uuid);
  insert into public.audit_log (org_id, user_id, table_name, row_id, action, old_data, new_data)
  values (
    v_org,
    auth.uid(),
    'org_settings',
    nullif(coalesce(v_new->>'id', v_old->>'id'), '')::uuid,
    tg_op,
    v_old,
    v_new
  );
  return coalesce(new, old);
end $$;

drop trigger if exists trg_org_settings_audit on public.org_settings;
create trigger trg_org_settings_audit
after insert or update or delete on public.org_settings
for each row execute function public.audit_settings_row();

-- ── 2. Revoke tenant/service-only RPCs reopened by the blanket grant ────────
-- 20261222000000_harden_grants.sql granted EXECUTE on every SECURITY DEFINER
-- function to authenticated. These functions accept an org id or mutate billing
-- and must only be reachable through server code with the service role.
do $$
declare f record;
  sensitive text[] := array[
    'seed_org_permissions',
    'rate_limit_hit',
    'resolve_entitlements',
    'org_usage',
    'settle_subscription_payment',
    'run_subscription_lifecycle',
    'platform_billing_identity'
  ];
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.proname = any (sensitive)
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

comment on function public.audit_settings_row() is
  'Settings audit writer that records auth.uid() as the actor.';
comment on function public.can_write_setting(text) is
  'Per-key write authority used by branch_settings RLS.';

-- >>> 20261231000000_phase2_effective_settings.sql
-- Phase 2: settings-aware transaction readers. Supplied only; do not apply as
-- part of this read-only audit. This supersedes the legacy key reads left in
-- 20261217000020_place_sale_restore.sql and 0026_settings_system.sql.
--
-- Existing writers still write legacy org_settings keys, so the helper reads
-- canonical catalog keys first and legacy keys second. Invalid values fall back
-- to catalog defaults (or built-in defaults when a catalog row is missing).

-- ── 1. Validated effective-value helper ──────────────────────────────────────
create or replace function public.effective_setting(
  p_org uuid,
  p_key text,
  p_branch uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_session_org uuid := public.current_org();
  v_call_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_def public.setting_definitions%rowtype;
  v_canonical text;
  v_value jsonb;
  v_default jsonb := case
    when p_key in ('tax.gst_enabled', 'gst_enabled') then 'true'::jsonb
    when p_key in ('tax.gstin', 'gstin') then '""'::jsonb
    when p_key in ('tax.default_supply_type', 'default_supply_type') then '"intrastate"'::jsonb
    when p_key in ('tax.default_state_of_supply', 'default_state_of_supply') then '"Tamil Nadu"'::jsonb
    when p_key in ('tax.invoice_footer', 'invoice_footer') then '""'::jsonb
    when p_key in ('sales.max_discount_pct', 'max_staff_discount_pct') then '10'::jsonb
    when p_key in ('sales.quote_valid_days', 'quotation_valid_days') then '14'::jsonb
    when p_key in ('lab.lead_days', 'lab_lead_days') then '5'::jsonb
    when p_key in ('numbering.code_prefixes', 'code_prefixes') then '{}'::jsonb
    when p_key like 'module.%' then 'true'::jsonb
    else null
  end;
begin
  -- Authenticated callers are bound to their own organisation. Service-role
  -- callers (storefront checkout) pass an explicit org id.
  if v_session_org is not null then
    if p_org is distinct from v_session_org then
      raise exception 'Organisation mismatch for setting %', p_key;
    end if;
  elsif v_call_role <> 'service_role' and session_user <> 'postgres' then
    raise exception 'No organisation context for setting %', p_key;
  end if;

  select d.* into v_def
    from public.setting_definitions d
   where not d.deprecated
     and (d.key = p_key or d.legacy_key = p_key)
   order by case when d.key = p_key then 0 else 1 end
   limit 1;

  v_canonical := coalesce(v_def.key, p_key);
  v_default := coalesce(v_def.default_value, v_default);

  if v_def.scope = 'branch' and p_branch is not null then
    select s.value into v_value
      from public.branch_settings s
     where s.org_id = p_org
       and s.branch_id = p_branch
       and s.key = v_canonical;
  end if;

  if v_value is null then
    select s.value into v_value
      from public.org_settings s
     where s.org_id = p_org
       and (
         s.key = v_canonical
         or s.key = p_key
         or (v_def.legacy_key is not null and s.key = v_def.legacy_key)
       )
     order by case
       when s.key = v_canonical then 0
       when s.key = p_key then 1
       else 2
     end
     limit 1;
  end if;

  if v_value is not null and public.validate_setting_value(v_canonical, v_value) then
    return v_value;
  end if;

  return coalesce(v_default, 'null'::jsonb);
end $$;

revoke all on function public.effective_setting(uuid,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.effective_setting(uuid,text,uuid) to authenticated, service_role;

comment on function public.effective_setting(uuid,text,uuid) is
  'Validated org/branch effective setting with canonical-first, legacy-fallback resolution and fail-closed defaults.';

-- ── 2. place_sale: org-bound settings, advisory lock, canonical transaction values ──
create or replace function public.place_sale(p jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_session_org uuid := public.current_org();
  v_requested_org uuid := case
    when p->>'org_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then (p->>'org_id')::uuid
  end;
  v_call_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_org uuid := coalesce(v_session_org, v_requested_org);
  v_kind text := p->>'kind';
  v_cust uuid := (p->>'customer_id')::uuid;
  v_branch uuid := (p->>'branch_id')::uuid;
  v_rx_id uuid := (p->>'prescription_id')::uuid;
  v_qid uuid := (p->>'quotation_id')::uuid;
  v_rx jsonb; v_role text; v_maxdisc numeric;
  v_gst boolean;
  v_lead int;
  v_quote_days int;
  v_supply_type text;
  v_default_supply text;
  v_state_of_supply text;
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
  if v_session_org is not null and v_requested_org is not null and v_requested_org <> v_session_org then
    raise exception 'Organisation mismatch';
  end if;
  if v_org is null then
    if v_call_role <> 'service_role' and current_user <> 'postgres' then
      raise exception 'Only approved staff can create sales';
    end if;
    raise exception 'An organisation is required for storefront sales';
  end if;
  if v_kind not in ('quotation','order') then raise exception 'Unknown sale type'; end if;

  -- Resolved from validated catalog values, not hardcoded transaction defaults.
  v_gst := coalesce((public.effective_setting(v_org, 'tax.gst_enabled') #>> '{}')::boolean, true);
  v_lead := least(365, greatest(1, coalesce((public.effective_setting(v_org, 'lab.lead_days') #>> '{}')::int, 5)));
  v_quote_days := least(365, greatest(1, coalesce((public.effective_setting(v_org, 'sales.quote_valid_days') #>> '{}')::int, 14)));
  v_default_supply := case
    when public.effective_setting(v_org, 'tax.default_supply_type') #>> '{}' = 'interstate' then 'interstate'
    else 'intrastate'
  end;
  v_supply_type := case
    when p->>'supply_type' in ('intrastate','interstate') then p->>'supply_type'
    else v_default_supply
  end;
  v_state_of_supply := coalesce(
    nullif(p->>'state_of_supply', ''),
    nullif(public.effective_setting(v_org, 'tax.default_state_of_supply') #>> '{}', ''),
    'Tamil Nadu'
  );

  -- Replay: return the original sale instead of creating a second one.
  if v_idem is not null then
    -- Serialise concurrent replays before the read; keep the unique-violation
    -- fallback below for callers that omitted an idempotency key.
    perform pg_advisory_xact_lock(hashtextextended(v_org::text || v_idem, 0));
    select id, code into v_id, v_code
      from sales where org_id = v_org and idempotency_key = v_idem limit 1;
    if v_id is not null then
      return jsonb_build_object('id', v_id, 'code', v_code, 'idempotent', true);
    end if;
  end if;

  select role_key into v_role from profiles where id = auth.uid();
  v_maxdisc := least(100, greatest(0, coalesce(
    (public.effective_setting(v_org, 'sales.max_discount_pct') #>> '{}')::numeric, 10
  )));
  if not exists (select 1 from customers where id = v_cust and org_id = v_org) then raise exception 'Choose a customer'; end if;
  if not exists (select 1 from branches where id = v_branch and org_id = v_org) then raise exception 'Choose a branch'; end if;
  if v_rx_id is not null then
    select to_jsonb(r) into v_rx from prescriptions r
     where r.id = v_rx_id and r.customer_id = v_cust and r.org_id = v_org;
    if v_rx is null then raise exception 'That prescription does not belong to this customer'; end if;
  end if;
  if v_qid is not null and not exists (
    select 1 from sales
     where id = v_qid and org_id = v_org and kind = 'quotation' and status in ('draft','sent')
  ) then raise exception 'That quotation can no longer be converted'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  begin
    insert into sales (org_id, branch_id, kind, customer_id, prescription_id, rx_snapshot, source_quotation_id,
      status, notes, gst_applied, supply_type, state_of_supply, recipient_gstin, valid_until, idempotency_key)
    values (v_org, v_branch, v_kind, v_cust, v_rx_id, v_rx, v_qid, 'draft', nullif(p->>'notes',''),
      v_gst, v_supply_type, v_state_of_supply, v_recipient_gstin,
      case when v_kind = 'quotation' then coalesce((p->>'valid_until')::date, current_date + v_quote_days) end,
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
    insert into payments (org_id, sale_id, amount, method, reference)
    values (v_org, v_id, v_pay, coalesce(p->'payment'->>'method','cash'),
      nullif(p->'payment'->>'reference',''));
  end if;

  return jsonb_build_object('id', v_id, 'code', v_code);
end $$;

revoke all on function public.place_sale(jsonb) from public, anon;
grant execute on function public.place_sale(jsonb) to authenticated, service_role;

comment on function public.place_sale(jsonb) is
  'Sales writer bound to the quote/session org with validated settings values and idempotency locking.';

-- ── 3. next_code: canonical prefix with legacy fallback ──────────────────────
create or replace function public.next_code(p_org uuid, p_key text, p_prefix text) returns text
language plpgsql security definer set search_path = public as $$
declare
  n int;
  v_prefixes jsonb;
  v_prefix text;
begin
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
  insert into counters(org_id,key,value) values (p_org,p_key,1)
  on conflict (org_id,key) do update set value = counters.value + 1 returning value into n;
  return v_prefix || lpad(n::text, 4, '0');
end $$;

revoke all on function public.next_code(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.next_code(uuid,text,text) to authenticated, service_role;

comment on function public.next_code(uuid,text,text) is
  'Sequential document code generator using the validated numbering.code_prefixes catalog value.';

-- >>> 20270104000000_service_role_context_fix.sql
-- Forward repair: the live database carries the Phase 0/2 org guards
-- that check request.jwt.claim.role directly. PostgREST service-role calls do
-- not populate that GUC the way direct SQL sessions do, so storefront checkout
-- was rejected with "No organisation context ..." even though the caller is a
-- trusted service role passing an explicit org id.
--
-- Same rule as place_sale: accept an explicit org from service_role/postgres,
-- while authenticated staff remain bound to public.current_org(). No RLS or
-- staff permission check is weakened.

-- effective_setting: service-org guard repair

create or replace function public.effective_setting(
  p_org uuid,
  p_key text,
  p_branch uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_session_org uuid := public.current_org();
  v_call_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_service boolean := v_call_role = 'service_role' or current_user in ('service_role', 'postgres');
  v_def public.setting_definitions%rowtype;
  v_canonical text;
  v_value jsonb;
  v_default jsonb := case
    when p_key in ('tax.gst_enabled', 'gst_enabled') then 'true'::jsonb
    when p_key in ('tax.gstin', 'gstin') then '""'::jsonb
    when p_key in ('tax.default_supply_type', 'default_supply_type') then '"intrastate"'::jsonb
    when p_key in ('tax.default_state_of_supply', 'default_state_of_supply') then '"Tamil Nadu"'::jsonb
    when p_key in ('tax.invoice_footer', 'invoice_footer') then '""'::jsonb
    when p_key in ('sales.max_discount_pct', 'max_staff_discount_pct') then '10'::jsonb
    when p_key in ('sales.quote_valid_days', 'quotation_valid_days') then '14'::jsonb
    when p_key in ('lab.lead_days', 'lab_lead_days') then '5'::jsonb
    when p_key in ('numbering.code_prefixes', 'code_prefixes') then '{}'::jsonb
    when p_key like 'module.%' then 'true'::jsonb
    else null
  end;
begin
  -- Authenticated callers are bound to their own organisation. Service-role
  -- callers (storefront checkout) pass an explicit org id.
  if v_session_org is not null then
    if p_org is distinct from v_session_org then
      raise exception 'Organisation mismatch for setting %', p_key;
    end if;
  elsif not v_service then
    raise exception 'No organisation context for setting %', p_key;
  end if;

  select d.* into v_def
    from public.setting_definitions d
   where not d.deprecated
     and (d.key = p_key or d.legacy_key = p_key)
   order by case when d.key = p_key then 0 else 1 end
   limit 1;

  v_canonical := coalesce(v_def.key, p_key);
  v_default := coalesce(v_def.default_value, v_default);

  if v_def.scope = 'branch' and p_branch is not null then
    select s.value into v_value
      from public.branch_settings s
     where s.org_id = p_org
       and s.branch_id = p_branch
       and s.key = v_canonical;
  end if;

  if v_value is null then
    select s.value into v_value
      from public.org_settings s
     where s.org_id = p_org
       and (
         s.key = v_canonical
         or s.key = p_key
         or (v_def.legacy_key is not null and s.key = v_def.legacy_key)
       )
     order by case
       when s.key = v_canonical then 0
       when s.key = p_key then 1
       else 2
     end
     limit 1;
  end if;

  if v_value is not null and public.validate_setting_value(v_canonical, v_value) then
    return v_value;
  end if;

  return coalesce(v_default, 'null'::jsonb);
end $$;

revoke all on function public.effective_setting(uuid,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.effective_setting(uuid,text,uuid) to authenticated, service_role;

comment on function public.effective_setting(uuid,text,uuid) is
  'Validated org/branch effective setting with canonical-first, legacy-fallback resolution and fail-closed defaults.';



-- next_code: service-org guard repair

create or replace function public.next_code(p_org uuid, p_key text, p_prefix text) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session_org uuid := public.current_org();
  v_call_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_service boolean := v_call_role = 'service_role' or current_user in ('service_role', 'postgres');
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
  elsif not v_service then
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
