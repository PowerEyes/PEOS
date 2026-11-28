-- PowerOS module 03_clinical_crm_portal: Eye examinations, loyalty, CRM automation, family, customer self-service and documents, repair photos, sale/Rx lifecycle
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 0014_eye_examination_loyalty.sql, 0015_crm_automation.sql, 0016_family_members_optin.sql, 0017_staff_signup_profiles.sql, 0018_customer_self_access.sql, 0019_customer_document_access.sql, 0020_display_shelf_repair_photos.sql, 0021_sale_rx_lifecycle.sql

-- >>> 0014_eye_examination_loyalty.sql
-- ── Eye Examination records ───────────────────────────────────────────────────
create table if not exists eye_examinations (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id),
  branch_id       uuid references branches(id),
  customer_id     uuid not null references customers(id),
  appointment_id  uuid references appointments(id),
  examiner_name   text,

  -- Unaided visual acuity
  va_od_dist_ua   text,  -- e.g. "6/60", "6/18", "6/6"
  va_os_dist_ua   text,
  va_od_near_ua   text,  -- e.g. "N36", "N12", "N6"
  va_os_near_ua   text,

  -- Aided visual acuity (with existing correction)
  va_od_dist_a    text,
  va_os_dist_a    text,
  va_od_near_a    text,
  va_os_near_a    text,

  -- Auto-refractor readings
  ar_od_sph       numeric(5,2), ar_od_cyl numeric(5,2), ar_od_axis int,
  ar_os_sph       numeric(5,2), ar_os_cyl numeric(5,2), ar_os_axis int,

  -- Final subjective refraction (auto-fills prescription)
  od_sph          numeric(5,2), od_cyl numeric(5,2), od_axis int,
  od_add          numeric(4,2), od_va text,
  os_sph          numeric(5,2), os_cyl numeric(5,2), os_axis int,
  os_add          numeric(4,2), os_va text,
  pd_far          numeric(4,1), pd_near numeric(4,1),

  -- Clinical findings
  cover_test      text default 'orthophoria',
  iop_od          numeric(4,1), iop_os numeric(4,1),
  colour_vision   text default 'normal',
  confrontation   text default 'full',
  anterior_od     text default 'clear', anterior_os text default 'clear',
  fundus_od       text, fundus_os text,
  disc_od         text, disc_os text,
  cup_disc_od     text, cup_disc_os text,
  macula_od       text, macula_os text,
  vessels_od      text, vessels_os text,

  -- Recommendations
  rx_type         text,  -- single_vision, progressive, bifocal, reading, nil
  recommended_index numeric(4,2),
  lens_recommendation text,
  notes           text,
  next_review_months int default 24,

  -- Link to auto-created prescription
  prescription_id uuid references prescriptions(id),

  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);

alter table eye_examinations enable row level security;
create policy eye_exam_staff on eye_examinations for all using (org_id = public.current_org());
-- Customer can read their own exams
create policy eye_exam_customer on eye_examinations for select to authenticated
  using (customer_id in (select id from customers where auth_user_id = auth.uid()));

-- ── Loyalty rules table (configurable earn/redeem rates) ──────────────────────
create table if not exists loyalty_rules (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) unique,
  earn_rate   int not null default 10,   -- points per ₹100 spent
  redeem_rate int not null default 100,  -- points needed for ₹10 discount
  min_redeem  int not null default 100,  -- minimum points to redeem at once
  max_redeem_pct int not null default 20, -- max % of bill that can be paid in points
  updated_at  timestamptz default now()
);
alter table loyalty_rules enable row level security;
create policy loyalty_rules_staff on loyalty_rules for all using (org_id = public.current_org());

-- Seed default rules
insert into loyalty_rules (org_id, earn_rate, redeem_rate, min_redeem, max_redeem_pct)
values ('00000000-0000-0000-0000-000000000001', 10, 100, 100, 20)
on conflict (org_id) do nothing;

-- ── Loyalty ledger (ensure it exists) ─────────────────────────────────────────
create table if not exists loyalty_ledger (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id),
  customer_id uuid not null references customers(id),
  delta       int  not null,              -- +ve = earned, -ve = redeemed/expired
  reason      text not null,             -- 'purchase', 'referral', 'birthday', 'redemption', 'manual'
  ref_id      uuid,                       -- sale_id or other reference
  staff_note  text,
  created_at  timestamptz default now()
);
alter table loyalty_ledger enable row level security;
create policy loyalty_ledger_staff on loyalty_ledger for all using (org_id = public.current_org());
create policy loyalty_ledger_customer on loyalty_ledger for select to authenticated
  using (customer_id in (select id from customers where auth_user_id = auth.uid()));

create index if not exists idx_loyalty_customer on loyalty_ledger(customer_id);
create index if not exists idx_loyalty_created on loyalty_ledger(created_at desc);

-- ── GSTIN column on customers (for GSTR-1 B2B) ───────────────────────────────
alter table customers add column if not exists gstin text;
alter table customers add column if not exists state_code text;

-- >>> 0015_crm_automation.sql
-- ── CRM Automation tables ─────────────────────────────────────────────────────

-- WhatsApp message log — every message sent, success or fail
create table if not exists whatsapp_log (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id),
  customer_id  uuid references customers(id),
  phone        text not null,
  template     text not null,
  category     text not null,  -- rx_expiry | birthday | order_update | cart_recovery | manual
  status       text not null default 'sent', -- sent | failed | delivered | read
  wa_message_id text,          -- Meta's message ID for delivery tracking
  error        text,
  metadata     jsonb default '{}',
  sent_at      timestamptz default now()
);
alter table whatsapp_log enable row level security;
create policy wa_log_staff on whatsapp_log for all using (org_id = public.current_org());
create index if not exists idx_wa_log_customer on whatsapp_log(customer_id);
create index if not exists idx_wa_log_category on whatsapp_log(category, sent_at desc);

-- Cron run log — every automation execution
create table if not exists cron_runs (
  id             uuid primary key default gen_random_uuid(),
  job_name       text not null,
  status         text not null default 'running', -- running | completed | failed
  messages_sent  int  not null default 0,
  messages_failed int not null default 0,
  details        jsonb default '{}',
  error          text,
  started_at     timestamptz default now(),
  finished_at    timestamptz
);
alter table cron_runs enable row level security;
create policy cron_runs_staff on cron_runs for all using (true);

-- Cart sync — logged-in customers' cart synced to DB for abandoned cart detection
-- 0010_cart_checkout created a customer-only cart_items with no org_id. The
-- storefront sync and the abandoned-cart automation both write/read org_id,
-- notified_at and the price breakdown, so the legacy table is replaced rather
-- than reused (a database that already has the org-scoped shape is untouched).
do $$ begin
  if to_regclass('public.cart_items') is not null
     and not exists (select 1 from information_schema.columns
                      where table_schema = 'public' and table_name = 'cart_items'
                        and column_name = 'org_id') then
    drop table public.cart_items cascade;
  end if;
end $$;
create table if not exists cart_items (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id),
  customer_id    uuid not null references customers(id),
  product_id     uuid references products(id),
  product_name   text,
  qty            int  not null default 1,
  frame_price    numeric(10,2),
  lens_package   text,
  lens_total     numeric(10,2),
  total          numeric(10,2),
  rx_data        jsonb,
  notified_at    timestamptz,  -- when abandoned cart message was sent
  created_at     timestamptz default now(),
  updated_at     timestamptz default now()
);
alter table cart_items enable row level security;
create policy cart_staff    on cart_items for all using (org_id = public.current_org());
create policy cart_customer on cart_items for all to authenticated using (
  customer_id = (select id from customers where auth_user_id = auth.uid() limit 1));

-- CRM automation settings per org
create table if not exists crm_settings (
  id                        uuid primary key default gen_random_uuid(),
  org_id                    uuid not null references organizations(id) unique,
  rx_reminder_enabled       boolean not null default true,
  rx_reminder_days_before   int     not null default 30,
  birthday_enabled          boolean not null default true,
  birthday_coupon_pct       int     not null default 10,
  order_updates_enabled     boolean not null default true,
  cart_recovery_enabled     boolean not null default true,
  cart_recovery_hours       int     not null default 4,  -- hours before sending reminder
  wa_provider               text    not null default 'meta', -- meta | interakt | wati
  wa_phone_number_id        text,   -- Meta Phone Number ID
  wa_access_token_set       boolean not null default false,  -- whether secret is set in vault
  updated_at                timestamptz default now()
);
alter table crm_settings enable row level security;
create policy crm_settings_staff on crm_settings for all using (org_id = public.current_org());

insert into crm_settings (org_id) values ('00000000-0000-0000-0000-000000000001')
on conflict (org_id) do nothing;

-- Enable pg_cron extension (needs superuser, run from Supabase Dashboard > Extensions if not enabled)
-- create extension if not exists pg_cron schema extensions;

-- Scheduled cron jobs (uncomment after enabling pg_cron and deploying Edge Functions)
-- select cron.schedule('rx-expiry-9am',   '0 9 * * *', $$select extensions.http_post('https://YOUR_PROJECT.supabase.co/functions/v1/rx-expiry-reminder', headers:='{"Authorization":"Bearer SERVICE_ROLE_KEY"}'::jsonb, body:='{}'::jsonb)$$);
-- select cron.schedule('birthday-9am',    '0 9 * * *', $$select extensions.http_post('https://YOUR_PROJECT.supabase.co/functions/v1/birthday-greeting',   headers:='{"Authorization":"Bearer SERVICE_ROLE_KEY"}'::jsonb, body:='{}'::jsonb)$$);
-- select cron.schedule('cart-recovery-4h','0 */4 * * *',$$select extensions.http_post('https://YOUR_PROJECT.supabase.co/functions/v1/abandoned-cart',      headers:='{"Authorization":"Bearer SERVICE_ROLE_KEY"}'::jsonb, body:='{}'::jsonb)$$);

comment on table whatsapp_log  is 'Log of every WhatsApp message sent by automation';
comment on table cron_runs     is 'Execution log for all scheduled automation jobs';

-- >>> 0016_family_members_optin.sql
-- ── Family members table ──────────────────────────────────────────────────────
create table if not exists family_members (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id),
  customer_id  uuid not null references customers(id) on delete cascade,
  name         text not null,
  relationship text not null default 'family',   -- spouse|child|parent|sibling|other
  dob          date,
  gender       text,
  phone        text,
  notes        text,
  created_at   timestamptz default now()
);
alter table family_members enable row level security;
create policy fm_staff    on family_members for all using (org_id = public.current_org());
create policy fm_customer on family_members for all to authenticated using (
  customer_id = (select id from customers where auth_user_id = auth.uid() limit 1));

-- Allow prescriptions to be linked to a family member
alter table prescriptions add column if not exists family_member_id uuid references family_members(id);
create index if not exists idx_prescriptions_family on prescriptions(family_member_id);

-- ── WhatsApp opt-in on customer record ────────────────────────────────────────
alter table customers add column if not exists whatsapp_opt_in boolean not null default false;
alter table customers add column if not exists whatsapp_opt_in_at timestamptz;

-- Backfill: opt in customers who have already received messages (they haven't opted out)
-- update customers set whatsapp_opt_in = true where phone is not null and phone != '';

comment on column customers.whatsapp_opt_in    is 'Customer consented to receive WhatsApp marketing messages';
comment on column customers.whatsapp_opt_in_at is 'Timestamp when customer gave consent';

-- ── Offers / campaigns table ──────────────────────────────────────────────────
create table if not exists offers (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id),
  title        text not null,
  subtitle     text,
  description  text,
  image_url    text,
  badge        text,              -- "SALE", "NEW", "LIMITED"
  coupon_code  text,              -- optional linked coupon
  bg_color     text default '#0B1B36',
  text_color   text default '#FFFFFF',
  cta_label    text default 'Shop Now',
  cta_href     text default '/eyeglasses',
  valid_from   date,
  valid_until  date,
  display_order int default 0,
  is_active    boolean not null default true,
  created_at   timestamptz default now()
);
alter table offers enable row level security;
create policy offers_staff  on offers for all using (org_id = public.current_org());
create policy offers_public on offers for select to anon, authenticated using (
  is_active = true
  and (valid_from is null or valid_from <= current_date)
  and (valid_until is null or valid_until >= current_date));

-- Seed sample offers
insert into offers (org_id,title,subtitle,description,badge,coupon_code,bg_color,cta_label,cta_href,valid_until)
values
  ('00000000-0000-0000-0000-000000000001','Flat 10% Off Everything','Use code POWER10 at checkout','Applies on all frames, sunglasses and lenses. No minimum order.','LIMITED TIME','POWER10','#0B1B36','Shop Now →','/eyeglasses','2026-12-31'),
  ('00000000-0000-0000-0000-000000000001','Buy 1 Get 1 on Sunglasses','On selected brands','Choose any two sunglasses from our BOGO collection and pay for just one.','BOGO',null,'#D97706','Shop Sunglasses →','/sunglasses','2026-12-31'),
  ('00000000-0000-0000-0000-000000000001','Kids Eyewear Fest','Extra 15% on kids frames','Safe, durable and stylish frames for children. Use code EYES100.','KIDS','EYES100','#1D4ED8','Shop Kids →','/kids','2026-12-31'),
  ('00000000-0000-0000-0000-000000000001','Free Eye Test','Professional eye test, no charge','Book your comprehensive eye test at our Mogappair East store. Walk-in or book online.','FREE',null,'#065F46','Book Now →','/eye-test',null)
on conflict do nothing;

grant select on offers to anon, authenticated;

-- >>> 0017_staff_signup_profiles.sql
-- PowerOS 0017: staff signups must land in profiles as PENDING so an owner can
-- approve them from PowerOS -> Staff (SETUP.md steps 7-8, /staff page).
--
-- Migration 0013 made the auth trigger create customer records for website
-- signups and *skip* staff signups entirely, which left new ERP "Request access"
-- signups with no profiles row at all: they could log in but never appear in
-- Staff -> Pending, and current_org() stayed null forever.
--
-- Contract (documented in 0013):
--   raw_user_meta_data.is_staff = 'true'  -> pending staff profile
--   otherwise                             -> website customer record
create or replace function public.sync_auth_to_customer()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := '00000000-0000-0000-0000-000000000001';
  v_br   uuid;
  v_name text;
  v_phone text;
begin
  -- Staff registration (PowerOS "Request access") -> pending profile
  if (new.raw_user_meta_data->>'is_staff') = 'true' then
    insert into public.profiles (id, full_name)
    values (
      new.id,
      coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1))
    )
    on conflict (id) do nothing;
    return new;
  end if;

  -- Website registration -> customer record
  if exists (select 1 from public.customers where auth_user_id = new.id) then return new; end if;

  select id into v_br from public.branches where org_id = v_org and is_active = true order by name limit 1;
  v_name  := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''), split_part(new.email,'@',1), 'Customer');
  v_phone := coalesce(nullif(trim(new.raw_user_meta_data->>'phone'),''), '');

  insert into public.customers (org_id, branch_id, full_name, phone, email, auth_user_id, city, state, pincode, notes)
  values (v_org, v_br, v_name, v_phone, new.email, new.id, 'Chennai','Tamil Nadu','600037','Auto-created from website portal');

  return new;
end $$;

-- >>> 0018_customer_self_access.sql
-- Website customers must be able to read/update their own customers row.
--
-- Migration 0001 only granted `org_id = public.current_org()`, which resolves
-- via the profiles table and is therefore NULL for non-staff website logins.
-- Every portal page calls getCustomer() -> `customers where auth_user_id =
-- auth.uid()`, and the customer-read policies on sales/prescriptions/
-- appointments/loyalty_ledger all depend on that same subquery — so without
-- this policy the whole /my/* portal bounced users back to /my/login.

create policy cust_self_select on customers
  for select to authenticated
  using (auth_user_id = auth.uid());

create policy cust_self_update on customers
  for update to authenticated
  using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());

comment on policy cust_self_select on customers is
  'A logged-in website customer can read their own profile row';
comment on policy cust_self_update on customers is
  'A logged-in website customer can edit their own profile row';

-- >>> 0019_customer_document_access.sql
-- ── Customer-readable document rows for the portal ────────────────────────────
-- Powers /my/documents and repairs the data visibility of the existing portal
-- pages (/my/orders, /my/payments, /my/prescriptions, /my/repairs …).
--
-- Why this is needed: every base SELECT policy on sales / sale_lines /
-- payments / prescriptions / repairs / appointments is
-- `org_id = public.current_org()`, and current_org() resolves via
-- `profiles … is_approved` — which is NULL for website customers (they have no
-- approved staff profile; see 0018). A NULL comparison silently returns zero
-- rows in PostgREST, so the portal queries succeed but always come back empty.
--
-- These policies grant SELECT on a customer's OWN rows only (keyed on
-- auth.uid() → customers.auth_user_id), and each one is created only when a
-- policy of the same name does not already exist — so this file is safe to run
-- on databases that were patched manually (it will simply no-op).

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'sales_customer_select') then
    create policy sales_customer_select on public.sales
      for select to authenticated
      using (customer_id in (select id from public.customers where auth_user_id = auth.uid()));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'sale_lines_customer_select') then
    create policy sale_lines_customer_select on public.sale_lines
      for select to authenticated
      using (sale_id in (select id from public.sales
                         where customer_id in (select id from public.customers where auth_user_id = auth.uid())));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'payments_customer_select') then
    create policy payments_customer_select on public.payments
      for select to authenticated
      using (sale_id in (select id from public.sales
                         where customer_id in (select id from public.customers where auth_user_id = auth.uid())));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'prescriptions_customer_select') then
    create policy prescriptions_customer_select on public.prescriptions
      for select to authenticated
      using (customer_id in (select id from public.customers where auth_user_id = auth.uid()));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'repairs_customer_select') then
    create policy repairs_customer_select on public.repairs
      for select to authenticated
      using (customer_id in (select id from public.customers where auth_user_id = auth.uid()));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'appointments_customer_select') then
    create policy appointments_customer_select on public.appointments
      for select to authenticated
      using (customer_id in (select id from public.customers where auth_user_id = auth.uid()));
  end if;
end $$;

-- ── Prescription scans (private `prescriptions` bucket) ───────────────────────
-- Files are stored at <org_id>/<uuid>.jpg (see apps/erp/src/app/(app)/
-- prescriptions/view.tsx). The existing rx_files_read policy is org-scoped via
-- current_org(), which is NULL for customers — so let a customer read exactly
-- the objects attached to their own prescriptions (enables "View scan" on
-- /my/documents, which signs a short-lived URL server-side).
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'rx_files_customer_read') then
    create policy rx_files_customer_read on storage.objects
      for select to authenticated
      using (bucket_id = 'prescriptions'
        and exists (select 1 from public.prescriptions p
                    where p.image_path = name
                      and p.customer_id in (select id from public.customers where auth_user_id = auth.uid())));
  end if;
end $$;

-- >>> 0020_display_shelf_repair_photos.sql
-- ── 0020: Display & shelf management + repair photos & consent ────────────────
--
-- Part 1 — products gain display / shelf placement columns (managed from the
--         ERP product drawer's new "Display" tab and the top-level
--         "Display & Shelf" inventory tab).
-- Part 2 — repairs gain intake photos (<=3, customer or staff), staff
--         after-repair photos (<=3), and a recorded customer consent for
--         registering WITHOUT any photo.
-- Part 3 — private `repair-images` bucket at <org_id>/<customer_id>/<uuid>.jpg
--         so BOTH staff (org folder) and the owning customer (own folder)
--         can read the same objects.
-- Part 4 — RLS: customer INSERT on repairs (own customer, own org, forced
--         pending/unpaid) and authenticated read of active branches (the
--         portal register form needs a branch list; branches_anon only
--         covers the anon role, so /my/repairs.branches(name) is null today).

-- ── Part 1: products display & shelf ──────────────────────────────────────────
alter table products
  add column if not exists on_display boolean not null default true,
  add column if not exists display_section text not null default 'shelf',
  add column if not exists shelf_location text,
  add column if not exists display_order int not null default 0;

do $$ begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.products'::regclass
                   and conname = 'products_display_section_check') then
    alter table public.products add constraint products_display_section_check
      check (display_section in ('window','counter','wall','shelf','back_store'));
  end if;
end $$;

-- ── Part 2: repairs photos + consent ──────────────────────────────────────────
alter table repairs
  add column if not exists images text[] not null default '{}',
  add column if not exists after_images text[] not null default '{}',
  add column if not exists photo_consent boolean not null default false,
  add column if not exists photo_consent_at timestamptz;

-- ── Part 3: repair-images bucket + object policies ────────────────────────────
insert into storage.buckets (id, name, public)
  values ('repair-images', 'repair-images', false)
  on conflict do nothing;

do $$
begin
  -- Staff: any object under their own org folder (read + write).
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'repair_files_staff_read') then
    create policy repair_files_staff_read on storage.objects
      for select to authenticated
      using (bucket_id = 'repair-images'
        and (storage.foldername(name))[1] = public.current_org()::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'repair_files_staff_write') then
    create policy repair_files_staff_write on storage.objects
      for insert to authenticated
      with check (bucket_id = 'repair-images'
        and (storage.foldername(name))[1] = public.current_org()::text);
  end if;

  -- Customer: only objects under <their org>/< their customer id >/…
  -- (covers both their own uploads and staff uploads placed in their folder).
  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'repair_files_customer_read') then
    create policy repair_files_customer_read on storage.objects
      for select to authenticated
      using (bucket_id = 'repair-images'
        and exists (select 1 from public.customers c
                    where c.auth_user_id = auth.uid()
                      and (storage.foldername(name))[1] = c.org_id::text
                      and (storage.foldername(name))[2] = c.id::text));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'repair_files_customer_write') then
    create policy repair_files_customer_write on storage.objects
      for insert to authenticated
      with check (bucket_id = 'repair-images'
        and exists (select 1 from public.customers c
                    where c.auth_user_id = auth.uid()
                      and (storage.foldername(name))[1] = c.org_id::text
                      and (storage.foldername(name))[2] = c.id::text));
  end if;
end $$;

-- ── Part 4: portal RLS ────────────────────────────────────────────────────────
-- Customers can register a repair themselves. Tightened so they cannot forge
-- status/payment/ownership: pending + unpaid + own customer + own org; the
-- repairs_before trigger recomputes total_amount regardless of any input.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'repairs_customer_insert') then
    create policy repairs_customer_insert on public.repairs
      for insert to authenticated
      with check (
        status = 'pending'
        and paid = false
        and sale_id is null
        and (customer_id, org_id) in
            (select id, org_id from public.customers where auth_user_id = auth.uid()));
  end if;

  -- Branch picker for the register form (and fixes branches(name) on
  -- /my/repairs, which is null today because branches_anon targets only anon).
  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'branches_active_read') then
    create policy branches_active_read on public.branches
      for select to authenticated using (is_active);
  end if;
end $$;

-- >>> 0021_sale_rx_lifecycle.sql
-- ── 0021: POS prescription hard-copy gate + sale lifecycle events ─────────────
--
-- Part 1 — sales gain the staff consent attestation used when an order is
--         confirmed WITHOUT a prescription hard copy (the image itself lives
--         on prescriptions.image_path in the private `prescriptions` bucket,
--         already linked via sales.prescription_id / rx_snapshot).
-- Part 2 — prescriptions.source gains 'external' (prescriptions written by an
--         outside practice) + external_practice names the practice.
-- Part 3 — sale_events: customer-visible status history for orders, written
--         by triggers on sales so every lifecycle path is covered
--         (place_sale, advance_lab_orders, deliver_order, cancel_order,
--         markSent, quotation conversion) without touching those functions.
--         Mirrors repair_events (0008) but org_id is copied from the sale row
--         (NOT current_org()) so events also land for web/anon checkouts.
-- Part 4 — RLS: staff org read + customer read of THEIR OWN sale's events,
--         and customer read of their own repair_events (portal timeline on
--         /my/repairs/[id]).

-- ── Part 1: sales consent columns ─────────────────────────────────────────────
alter table sales
  add column if not exists rx_consent boolean not null default false,
  add column if not exists rx_consent_at timestamptz;

-- ── Part 2: external-practice prescriptions ───────────────────────────────────
alter table prescriptions
  add column if not exists external_practice text;

do $$ declare c record; begin
  -- Drop any existing check constraint that validates `source` (auto-named
  -- prescriptions_source_check, or a differently-named manual one), then
  -- re-add with 'external' included.
  for c in
    select conname from pg_constraint
    where conrelid = 'public.prescriptions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%source%'
  loop
    execute format('alter table public.prescriptions drop constraint %I', c.conname);
  end loop;
  alter table public.prescriptions add constraint prescriptions_source_check
    check (source in ('manual','ocr','external'));
end $$;

-- ── Part 3: sale_events + triggers ────────────────────────────────────────────
create table if not exists sale_events (
  id bigserial primary key,
  org_id uuid not null references organizations(id),
  sale_id uuid not null references sales(id) on delete cascade,
  from_status text, to_status text not null,
  note text, by_user uuid default auth.uid(), at timestamptz default now());
create index if not exists idx_sale_events_sale on sale_events (sale_id, at);

create or replace function public.sale_events_track() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into sale_events (org_id, sale_id, from_status, to_status, note)
    values (new.org_id, new.id, null, new.status,
            case when new.kind = 'quotation' then 'Quotation created'
                 else 'Order placed' end);
  elsif new.status is distinct from old.status then
    insert into sale_events (org_id, sale_id, from_status, to_status, note)
    values (new.org_id, new.id, old.status, new.status, null);
  end if;
  return new;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger
                 where tgrelid = 'public.sales'::regclass
                   and tgname = 'trg_sales_events') then
    create trigger trg_sales_events
      after insert or update on public.sales
      for each row execute function public.sale_events_track();
  end if;
end $$;

-- ── Part 4: RLS ───────────────────────────────────────────────────────────────
alter table sale_events enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'sale_events_staff_select') then
    create policy sale_events_staff_select on public.sale_events
      for select using (org_id = public.current_org());
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'sale_events_customer_select') then
    create policy sale_events_customer_select on public.sale_events
      for select to authenticated
      using (sale_id in (select id from public.sales
                         where customer_id in (select id from public.customers
                                               where auth_user_id = auth.uid())));
  end if;

  -- Portal repair timeline: customers can read the event history of their own
  -- repairs (base policy from 0008 is org-scoped = NULL for customers).
  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'repair_events_customer_select') then
    create policy repair_events_customer_select on public.repair_events
      for select to authenticated
      using (repair_id in (select id from public.repairs
                           where customer_id in (select id from public.customers
                                                 where auth_user_id = auth.uid())));
  end if;
end $$;
