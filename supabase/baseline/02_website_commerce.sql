-- PowerOS module 02_website_commerce: Storefront catalogue, cart/checkout, purchase invoices, lens recommendation, coupons and customer sync
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 0009_website.sql, 0010_cart_checkout.sql, 0011_purchase_invoices.sql, 0012_lens_recommendation.sql, 0013_customer_sync_coupons.sql

-- >>> 0009_website.sql
-- ── Public (anon) read policies for website ──────────────────────────────────
-- Products public catalog
create policy products_anon on products for select to anon
  using (visible_on_website and status = 'active');
create policy brands_anon on brands for select to anon using (true);
create policy lens_packages_anon on lens_packages for select to anon using (status = 'active');
create policy lens_options_anon on lens_options for select to anon using (status = 'active');
create policy branches_anon on branches for select to anon using (is_active);
create policy org_anon on organizations for select to anon using (true);

-- ── Product reviews ──────────────────────────────────────────────────────────
create table product_reviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  product_id uuid not null references products(id) on delete cascade,
  customer_id uuid references customers(id),
  reviewer_name text not null, reviewer_email text,
  rating int not null check (rating between 1 and 5),
  title text, body text, images text[] default '{}',
  verified_purchase boolean default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz default now());
create index on product_reviews (product_id, status);
alter table product_reviews enable row level security;
create policy reviews_anon on product_reviews for select to anon using (status = 'approved');
create policy reviews_staff on product_reviews for select using (org_id = public.current_org());
create policy reviews_insert on product_reviews for insert to anon with check (true);
create policy reviews_mgmt on product_reviews for update using (org_id = public.current_org());

-- Review summary view for product pages
create view product_review_summary as
  select product_id, count(*)::int as total_reviews, round(avg(rating)::numeric,1) as avg_rating,
    count(*) filter (where rating=5)::int as r5, count(*) filter (where rating=4)::int as r4,
    count(*) filter (where rating=3)::int as r3, count(*) filter (where rating=2)::int as r2,
    count(*) filter (where rating=1)::int as r1
  from product_reviews where status='approved' group by product_id;
grant select on product_review_summary to anon, authenticated;

-- Customer needs an auth_user_id link for portal (column must exist before the
-- policies below reference it)
alter table customers add column if not exists auth_user_id uuid references auth.users(id);
create index if not exists customers_auth_uid on customers (auth_user_id);

-- ── Wishlist (per customer, persisted) ──────────────────────────────────────
create table customer_wishlist (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  created_at timestamptz default now(), unique (customer_id, product_id));
alter table customer_wishlist enable row level security;
create policy wishlist_own on customer_wishlist for all using (
  customer_id = (select id from customers where auth_user_id = auth.uid() limit 1));

-- ── Website CMS content ──────────────────────────────────────────────────────
create table website_content (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  section text not null, -- 'hero','announcement','collection_banner','lenses_guide','promo'
  title text, subtitle text, body text, image_path text, video_url text, link text,
  badge text, cta_label text, cta_link text, bg_color text,
  display_order int not null default 0, is_active boolean not null default true,
  valid_from date, valid_until date, created_at timestamptz default now());
create index on website_content (org_id, section, is_active, display_order);
alter table website_content enable row level security;
create policy wc_anon on website_content for select to anon using (is_active and (valid_until is null or valid_until >= current_date));
create policy wc_staff on website_content for select using (org_id = public.current_org());
create policy wc_write on website_content for insert with check (org_id = public.current_org() and public.is_admin());
create policy wc_update on website_content for update using (org_id = public.current_org() and public.is_admin());

-- ── Loyalty points ledger ────────────────────────────────────────────────────
create table loyalty_ledger (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  customer_id uuid not null references customers(id),
  delta int not null, -- positive = earned, negative = redeemed
  reason text not null, ref_id uuid, created_at timestamptz default now());
create index on loyalty_ledger (org_id, customer_id, created_at desc);
alter table loyalty_ledger enable row level security;
create policy loyalty_staff on loyalty_ledger for select using (org_id = public.current_org());

create view customer_loyalty_balance as
  select org_id, customer_id, coalesce(sum(delta),0)::int as points
  from loyalty_ledger group by org_id, customer_id;

-- Seed default CMS content (placeholders that Power Eyes can replace via Website Controller)
insert into website_content (org_id, section, title, subtitle, cta_label, cta_link, display_order) values
  ('00000000-0000-0000-0000-000000000001','hero','Your Family''s Vision Partner','Eyewear, eye care and expert guidance for every generation.','Shop Eyewear','/eyeglasses',1),
  ('00000000-0000-0000-0000-000000000001','hero','Clearer Vision. Brighter Days.','Progressive lenses from ₹1,500. Perfect for every distance.','Explore Lenses','/lenses',2),
  ('00000000-0000-0000-0000-000000000001','announcement','Free adjustments on all frames. WhatsApp us anytime.',null,null,null,1),
  ('00000000-0000-0000-0000-000000000001','collection_banner','New Collection','Everyday Frames For Every Story','Shop Collection','/eyeglasses?collection=new',1),
  ('00000000-0000-0000-0000-000000000001','collection_banner','Progressive Lenses','Seamless Vision At Every Distance','Explore Progressive','/lenses',2),
  ('00000000-0000-0000-0000-000000000001','collection_banner','Prescription Sunglasses','See Clearly Everywhere','Shop Sunglasses','/sunglasses',3) on conflict do nothing;

-- >>> 0010_cart_checkout.sql
-- Cart (persistent per customer, website use only)
create table cart_items (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  lens_package_id uuid references lens_packages(id),
  option_ids uuid[] not null default '{}',
  qty int not null default 1 check (qty > 0),
  rx_snapshot jsonb,
  created_at timestamptz default now(),
  unique (customer_id, product_id, lens_package_id));

alter table cart_items enable row level security;
create policy cart_own on cart_items for all to authenticated
  using (customer_id = (select id from customers where auth_user_id = auth.uid() limit 1))
  with check (customer_id = (select id from customers where auth_user_id = auth.uid() limit 1));

-- Customer wishlist RLS (already created in 0009, verify)
-- Orders public view for customer (reads from sales table)
create or replace view customer_orders as
  select s.id, s.code, s.kind, s.status, s.payment_status, s.grand_total, s.paid_total,
    s.needs_lab, s.created_at, s.rx_snapshot, s.supply_type, s.customer_id,
    array_agg(json_build_object('description',l.description,'details',l.details,'qty',l.qty,'line_total',l.line_total,'line_type',l.line_type) order by l.line_no) as lines
  from sales s join sale_lines l on l.sale_id = s.id where s.kind = 'order'
  group by s.id;

-- Customer must link their auth account to their customer record
-- Done via API route after signup/login (see apps/web/src/app/api/customer-link/route.ts)
-- Their auth_user_id is stored on the customers table

-- Razorpay payment records
create table online_payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  sale_id uuid references sales(id),
  customer_id uuid not null references customers(id),
  razorpay_order_id text not null, razorpay_payment_id text, razorpay_signature text,
  amount numeric(12,2) not null, currency text not null default 'INR',
  status text not null default 'created' check (status in ('created','paid','failed')),
  created_at timestamptz default now());
alter table online_payments enable row level security;
create policy online_payments_insert on online_payments for insert to anon, authenticated with check (true);
create policy online_payments_own on online_payments for select to authenticated using (
  customer_id = (select id from customers where auth_user_id = auth.uid() limit 1));

-- Blog (CMS controlled from PowerOS Website Controller)
create table blog_posts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  slug text not null, title text not null, excerpt text, body text, cover_image text,
  tags text[] default '{}', author text, status text not null default 'draft' check (status in ('draft','published')),
  published_at timestamptz, created_at timestamptz default now(), unique (org_id, slug));
alter table blog_posts enable row level security;
create policy blog_anon on blog_posts for select to anon using (status = 'published');
create policy blog_staff on blog_posts for select using (org_id = public.current_org());
create policy blog_write on blog_posts for insert with check (org_id = public.current_org() and public.is_admin());
create policy blog_update on blog_posts for update using (org_id = public.current_org() and public.is_admin());

-- Public read for customer_orders view
grant select on customer_orders to authenticated;

-- >>> 0011_purchase_invoices.sql
-- ── Suppliers ────────────────────────────────────────────────────────────────
create table if not exists suppliers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  name text not null, gstin text, state text not null default 'Tamil Nadu',
  address text, phone text, email text, contact_person text,
  bank_name text, bank_account text, bank_ifsc text,
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz default now());
create index if not exists suppliers_org on suppliers(org_id, status);
alter table suppliers enable row level security;
do $$ begin
  if not exists(select 1 from pg_policies where tablename='suppliers' and policyname='suppliers_staff') then
    create policy suppliers_staff on suppliers for all using (org_id = public.current_org()); end if; end $$;

-- ── Purchase Invoices ─────────────────────────────────────────────────────────
create table if not exists purchase_invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  branch_id uuid references branches(id),
  supplier_id uuid references suppliers(id),
  supplier_name text not null, supplier_gstin text,
  invoice_no text not null, invoice_date date not null, due_date date, po_ref text,
  supply_type text not null default 'intrastate' check (supply_type in ('intrastate','interstate')),
  lines jsonb not null default '[]',
  subtotal numeric(12,2) not null default 0,
  taxable_value numeric(12,2) not null default 0,
  cgst_amount numeric(12,2) not null default 0,
  sgst_amount numeric(12,2) not null default 0,
  igst_amount numeric(12,2) not null default 0,
  grand_total numeric(12,2) not null default 0,
  paid_amount numeric(12,2) not null default 0,
  payment_date date, payment_mode text, payment_ref text,
  itc_eligible boolean not null default true,
  itc_claimed boolean not null default false,
  itc_claim_period text,
  gstr2a_matched boolean not null default false,
  status text not null default 'pending' check (status in ('draft','pending','paid','overdue','cancelled')),
  notes text, attachment_path text,
  created_by uuid references profiles(id),
  created_at timestamptz default now(), updated_at timestamptz default now());
create index if not exists pi_org_date on purchase_invoices(org_id, invoice_date desc);
create index if not exists pi_org_status on purchase_invoices(org_id, status);
-- 0006_finance_gst already created purchase_invoices with an older shape, so the
-- CREATE TABLE above was skipped on an existing database. Bring that table up to
-- the shape the view and triggers below expect.
alter table purchase_invoices add column if not exists due_date date;
alter table purchase_invoices add column if not exists po_ref text;
alter table purchase_invoices add column if not exists lines jsonb not null default '[]';
alter table purchase_invoices add column if not exists taxable_value numeric(12,2) not null default 0;
alter table purchase_invoices add column if not exists cgst_amount numeric(12,2) not null default 0;
alter table purchase_invoices add column if not exists sgst_amount numeric(12,2) not null default 0;
alter table purchase_invoices add column if not exists igst_amount numeric(12,2) not null default 0;
alter table purchase_invoices add column if not exists paid_amount numeric(12,2) not null default 0;
alter table purchase_invoices add column if not exists payment_date date;
alter table purchase_invoices add column if not exists payment_mode text;
alter table purchase_invoices add column if not exists payment_ref text;
alter table purchase_invoices add column if not exists itc_eligible boolean not null default true;
alter table purchase_invoices add column if not exists itc_claimed boolean not null default false;
alter table purchase_invoices add column if not exists itc_claim_period text;
alter table purchase_invoices add column if not exists gstr2a_matched boolean not null default false;
alter table purchase_invoices add column if not exists attachment_path text;
alter table purchase_invoices add column if not exists created_by uuid references profiles(id);
alter table purchase_invoices add column if not exists updated_at timestamptz not null default now();
-- widen the legacy status check ('unpaid','paid') to the full lifecycle
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'purchase_invoices'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%status%';
  if c is not null then execute format('alter table purchase_invoices drop constraint %I', c); end if;
end $$;
alter table purchase_invoices
  add constraint purchase_invoices_status_check
  check (status in ('unpaid','paid','draft','pending','overdue','cancelled'));
alter table purchase_invoices enable row level security;
do $$ begin
  if not exists(select 1 from pg_policies where tablename='purchase_invoices' and policyname='pi_staff') then
    create policy pi_staff on purchase_invoices for all using (org_id = public.current_org()); end if; end $$;

create or replace function public.touch_pi_updated() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists pi_touch on purchase_invoices;
create trigger pi_touch before update on purchase_invoices for each row execute function public.touch_pi_updated();

create or replace view public.itc_summary as
  select org_id, to_char(invoice_date,'YYYY-MM') as period,
    count(*)::int as invoice_count,
    sum(grand_total)::numeric(14,2) as total_purchases,
    sum(case when itc_eligible then cgst_amount else 0 end)::numeric(14,2) as eligible_cgst,
    sum(case when itc_eligible then sgst_amount else 0 end)::numeric(14,2) as eligible_sgst,
    sum(case when itc_eligible then igst_amount else 0 end)::numeric(14,2) as eligible_igst,
    sum(case when itc_eligible then cgst_amount+sgst_amount+igst_amount else 0 end)::numeric(14,2) as total_itc,
    sum(case when itc_claimed then cgst_amount+sgst_amount+igst_amount else 0 end)::numeric(14,2) as claimed_itc
  from purchase_invoices where status != 'cancelled'
  group by org_id, to_char(invoice_date,'YYYY-MM');
grant select on public.itc_summary to authenticated;

-- >>> 0012_lens_recommendation.sql
-- ── Add clinical range columns to lens_packages ──────────────────────────────
alter table lens_packages add column if not exists design text not null default 'single_vision'
  check (design in ('single_vision','progressive','bifocal','reading','plano','occupational'));
alter table lens_packages add column if not exists min_sph numeric(5,2) default -20.0;
alter table lens_packages add column if not exists max_sph numeric(5,2) default 20.0;
alter table lens_packages add column if not exists min_cyl numeric(5,2) default -6.0;
alter table lens_packages add column if not exists max_cyl numeric(5,2) default 0.0;
alter table lens_packages add column if not exists min_add numeric(4,2) default 0.0;
alter table lens_packages add column if not exists max_add numeric(4,2) default 4.0;
alter table lens_packages add column if not exists available_indexes text[] default array['1.56','1.60','1.67'];
alter table lens_packages add column if not exists included_coatings text[] default array['ar'];
alter table lens_packages add column if not exists min_age int default 0;
alter table lens_packages add column if not exists max_age int default 120;

-- Seed Power Eyes standard packages (edit base_price to match your actual pricing)
-- Run 0001-0003 migrations first, org_id must exist
do $$
declare org uuid := '00000000-0000-0000-0000-000000000001';
begin
  -- Single Vision packages
  insert into lens_packages(org_id,code,name,design,short_desc,features,base_price,mrp,
    min_sph,max_sph,min_cyl,max_cyl,available_indexes,included_coatings,display_order,status)
  values
  (org,'SV-CLEAR','Essential Clear','single_vision','Reliable vision for everyday use',
    array['Clear single vision','Scratch resistant coat','UV protection','Suitable for all frames'],
    1490,1990,-10.0,10.0,-4.0,0.0,array['1.56','1.60','1.67','1.74'],array['ar','scratch'],1,'active'),

  (org,'SV-BLUE','Blue Protect','single_vision','Comfort for digital life',
    array['Blocks harmful blue light','Reduces digital eye strain','Anti-reflective coating','100% UV protection'],
    1990,2490,-10.0,10.0,-4.0,0.0,array['1.56','1.60','1.67'],array['ar','blue_light','scratch'],2,'active'),

  (org,'SV-PHOTO','Photo Clear','single_vision','Indoor clear, outdoor dark',
    array['Darkens automatically in sunlight','Clear indoors in seconds','UV400 protection','One pair for all light'],
    2990,3490,-10.0,10.0,-4.0,0.0,array['1.56','1.60','1.67'],array['ar','photochromic','uv400'],3,'active'),

  -- Progressive packages
  (org,'PROG-COMFORT','Progressive Comfort','progressive','Seamless vision at every distance',
    array['Distance, intermediate & near in one lens','No visible line','Soft design for easy adaptation','Anti-reflective coating'],
    3990,4990,-10.0,10.0,-3.0,0.0,array['1.60','1.67'],array['ar','scratch'],4,'active'),

  (org,'PROG-PREMIUM','Progressive Premium','progressive','Premium free-form progressive',
    array['Wider vision zones','Personalised to your frame','Faster adaptation','Minimal peripheral distortion'],
    5990,7490,-12.0,10.0,-4.0,0.0,array['1.60','1.67','1.74'],array['ar','scratch','uv400'],5,'active'),

  (org,'PROG-BLUE','Progressive + Blue Light','progressive','Progressive with screen protection',
    array['All-distance vision','Blue light filter','Ideal for desk workers','Anti-reflective coating'],
    4990,5990,-10.0,10.0,-3.0,0.0,array['1.60','1.67'],array['ar','blue_light','scratch'],6,'active'),

  -- Bifocal
  (org,'BIF-STD','Bifocal Standard','bifocal','Proven correction for presbyopia',
    array['Visible reading segment','Wide distance zone','Durable CR-39 material','Free fitting at store'],
    1990,2490,-10.0,10.0,-3.0,0.0,array['1.56','1.60'],array['ar','scratch'],7,'active'),

  -- Reading
  (org,'READ-STD','Reading Glasses','reading','Clear near vision for reading',
    array['Optimised for 40cm reading distance','Lightweight','Anti-reflective coat','Suitable for all readers'],
    990,1490,0.0,8.0,-2.0,0.0,array['1.56','1.60'],array['ar'],8,'active')

  on conflict (org_id, code) do update set
    design=excluded.design, min_sph=excluded.min_sph, max_sph=excluded.max_sph,
    available_indexes=excluded.available_indexes, included_coatings=excluded.included_coatings;

  -- Index options (lens_options table)
  insert into lens_options(org_id,grp,name,code,description,price,badge,display_order,status)
  values
  (org,'index','1.56 Standard Index','IDX-156','Best optical clarity. Ideal for mild prescriptions (SE up to ±2.0D).',0,null,1,'active'),
  (org,'index','1.60 Mid Index','IDX-160','20% thinner than standard. Recommended for moderate powers (SE ±2.0 to ±4.0D).',500,null,2,'active'),
  (org,'index','1.67 High Index','IDX-167','Significantly thinner and lighter. Ideal for powers above ±4.0D.',1200,'Recommended',3,'active'),
  (org,'index','1.74 Ultra High Index','IDX-174','Our thinnest lens — up to 40% thinner than standard. For powers above ±6.0D.',2500,'For High Power',4,'active'),
  -- Add-ons
  (org,'addon','Anti-Reflective Coating','ADD-AR','Eliminates glare from screens, headlights and indoor lighting. Essential for all lenses.',0,'Included',1,'active'),
  (org,'addon','Blue Light Filter','ADD-BL','Filters high-energy visible blue light. Recommended for 4+ hours daily screen use.',600,'Most Popular',2,'active'),
  (org,'addon','Photochromic (Transitions)','ADD-PHO','Lens darkens automatically outdoors. Replaces the need for prescription sunglasses.',1800,null,3,'active'),
  (org,'addon','UV400 Protection','ADD-UV','Blocks 100% of UVA and UVB rays. Important for outdoor use and plus-power prescriptions.',400,null,4,'active'),
  (org,'addon','Scratch Resistant Coat','ADD-SCR','Hard coating that protects lens surface from everyday micro-scratches.',400,null,5,'active'),
  (org,'addon','Easy Clean Coating','ADD-EC','Hydrophobic and oleophobic coating — water and fingerprints slide right off.',600,null,6,'active'),
  (org,'addon','Tint (Sunglasses)','ADD-TINT','Fixed tint for prescription sunglasses. Choose from grey, brown or green.',800,null,7,'active')
  on conflict (org_id, code) do nothing;

end $$;

comment on column lens_packages.design is 'single_vision | progressive | bifocal | reading | plano | occupational';
comment on column lens_packages.available_indexes is 'Array of lens index values this package is available in';
comment on column lens_packages.included_coatings is 'Coatings already included in base_price (ar, scratch, blue_light, uv400, etc.)';

-- >>> 0013_customer_sync_coupons.sql
-- ── Auto-sync website signups → ERP customers ───────────────────────────────
-- Fires immediately when someone registers on the website.
-- Staff signups are skipped (they have is_staff=true in metadata).
create or replace function public.sync_auth_to_customer()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid := '00000000-0000-0000-0000-000000000001';
  v_br   uuid;
  v_name text;
  v_phone text;
begin
  -- Skip staff registrations
  if (new.raw_user_meta_data->>'is_staff') = 'true' then return new; end if;
  -- Skip if customer record already exists
  if exists (select 1 from public.customers where auth_user_id = new.id) then return new; end if;

  select id into v_br from public.branches where org_id = v_org and is_active = true order by name limit 1;
  v_name  := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''), split_part(new.email,'@',1), 'Customer');
  v_phone := coalesce(nullif(trim(new.raw_user_meta_data->>'phone'),''), '');

  insert into public.customers (org_id, branch_id, full_name, phone, email, auth_user_id, city, state, pincode, notes)
  values (v_org, v_br, v_name, v_phone, new.email, new.id, 'Chennai','Tamil Nadu','600037','Auto-created from website portal');

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.sync_auth_to_customer();

-- Backfill: link any existing auth users who don't yet have a customer record
-- (run once manually if you already have website users)
-- DO $$ ... END $$ -- uncomment and run if needed

-- ── Coupons ─────────────────────────────────────────────────────────────────
create table if not exists coupons (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id),
  code         text not null,
  description  text,
  type         text not null default 'percent' check (type in ('percent','fixed')),
  value        numeric(10,2) not null,
  min_order    numeric(10,2) not null default 0,
  max_uses     int,
  uses         int not null default 0,
  per_customer int not null default 1,
  valid_from   date,
  valid_until  date,
  applicable_to text[] default '{}', -- empty = all products
  is_active    boolean not null default true,
  created_at   timestamptz default now(),
  unique (org_id, code)
);
alter table coupons enable row level security;
create policy coupons_staff  on coupons for all  using (org_id = public.current_org());
create policy coupons_public on coupons for select to anon, authenticated using (is_active and (valid_until is null or valid_until >= current_date) and (valid_from is null or valid_from <= current_date));

-- Seed example coupons
insert into coupons (org_id, code, description, type, value, min_order, max_uses, valid_until)
values
  ('00000000-0000-0000-0000-000000000001','POWER10','10% off on all orders','percent',10,0,null,'2026-12-31'),
  ('00000000-0000-0000-0000-000000000001','EYES100','₹100 off on orders above ₹999','fixed',100,999,null,'2026-12-31'),
  ('00000000-0000-0000-0000-000000000001','NEWUSER','₹200 off for new customers','fixed',200,500,1,'2026-12-31'),
  ('00000000-0000-0000-0000-000000000001','FAMILY15','15% off for family plans','percent',15,0,null,'2026-12-31')
on conflict (org_id, code) do nothing;

-- Coupon usage log
create table if not exists coupon_uses (
  id          uuid primary key default gen_random_uuid(),
  coupon_id   uuid not null references coupons(id),
  customer_id uuid references customers(id),
  sale_id     uuid references sales(id),
  discount    numeric(10,2) not null,
  used_at     timestamptz default now()
);
alter table coupon_uses enable row level security;
create policy coupon_uses_staff on coupon_uses for all using (true);

-- ── Referrals ────────────────────────────────────────────────────────────────
create table if not exists referrals (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id),
  referrer_id      uuid not null references customers(id),
  referee_id       uuid references customers(id),
  referee_email    text,
  referral_code    text not null unique,
  status           text not null default 'pending' check (status in ('pending','converted','rewarded')),
  referrer_points  int not null default 200,
  referee_discount int not null default 100,
  converted_at     timestamptz,
  created_at       timestamptz default now()
);
alter table referrals enable row level security;
create policy referrals_staff on referrals for all using (org_id = public.current_org());
create policy referrals_own   on referrals for select to authenticated using (
  referrer_id = (select id from customers where auth_user_id = auth.uid() limit 1) or
  referee_id  = (select id from customers where auth_user_id = auth.uid() limit 1));

-- ── Customer portal columns (safe if already added) ──────────────────────────
alter table customers add column if not exists referral_code text unique;
alter table customers add column if not exists referred_by_customer uuid references customers(id);

-- Auto-generate referral code for existing customers
update customers set referral_code = 'PE'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6)) where referral_code is null;

-- Function to generate referral code on new customer insert
create or replace function public.set_referral_code() returns trigger language plpgsql as $$
begin
  if new.referral_code is null then
    new.referral_code := 'PE'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  end if; return new;
end $$;
drop trigger if exists customer_referral_code on public.customers;
create trigger customer_referral_code before insert on public.customers for each row execute function public.set_referral_code();

-- Grant select on coupons to website (anon can check if a coupon is valid)
grant select on coupons to anon, authenticated;
grant all on coupon_uses, referrals to authenticated;
