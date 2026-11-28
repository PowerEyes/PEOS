-- PowerOS module 04_catalog_cms_settings: Conversion features, CMS images, catalog views, settings system, branch media, purchase stock posting
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 0022_conversion_features.sql, 0023_website_cms_images.sql, 0024_catalog_today_views.sql, 0025_shape_chip_section.sql, 0026_settings_system.sql, 0027_branch_media.sql, 0028_data_integrity_fixes.sql, 0029_purchase_stock_posting.sql

-- >>> 0022_conversion_features.sql
-- 0022 — Tier 2 "meaningful conversion" website features
-- Run AFTER 0019 → 0020 → 0021 (Supabase SQL Editor).
--
--  1. public_catalog gains `stock_qty`  → "Only 2 left in stock" urgency labels
--  2. product_view_counts + RPC         → "8 people viewed this today" labels
--  3. public read on loyalty_rules      → "You'll earn +48 points" on the cart
--
-- All website code degrades gracefully when this file is not yet applied:
-- missing columns/functions are read with optional chaining and simply hide
-- the corresponding label.

-- ── 1. Stock count on the public catalog ─────────────────────────────────────
-- CREATE OR REPLACE may only append columns, so stock_qty goes last.
create or replace view public_catalog as
select p.id, p.org_id, p.kind, p.sku, b.name as brand, p.model, p.collection, p.gender, p.selling_price, p.mrp,
  p.power_eligible, p.featured, p.new_arrival, p.bestseller, p.short_desc, p.description, p.images, p.attrs,
  coalesce((select sum(s.qty) from stock s where s.product_id = p.id), 0) > 0 as in_stock,
  coalesce((select sum(s.qty) from stock s where s.product_id = p.id), 0)::int as stock_qty
from products p left join brands b on b.id = p.brand_id where p.visible_on_website and p.status = 'active';
grant select on public_catalog to anon, authenticated;

-- ── 2. Product view counters ─────────────────────────────────────────────────
-- One row per product: lifetime views + a today counter that resets when the
-- UTC date rolls over. trackView() bumps it via the RPC below.
create table if not exists product_view_counts (
  product_id  uuid primary key references products(id) on delete cascade,
  views       int not null default 0,
  today_views int not null default 0,
  counted_on  date not null default current_date,
  updated_at  timestamptz default now()
);

alter table product_view_counts enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'pvc_public_read') then
    create policy pvc_public_read on product_view_counts
      for select to anon, authenticated using (true);
  end if;
end $$;

-- SECURITY DEFINER so anon can bump counts without direct write access.
create or replace function public.bump_product_view(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into product_view_counts (product_id, views, today_views, counted_on)
  values (p_id, 1, 1, current_date)
  on conflict (product_id) do update set
    views = product_view_counts.views + 1,
    today_views = case when product_view_counts.counted_on = current_date
                        then product_view_counts.today_views + 1 else 1 end,
    counted_on = current_date,
    updated_at = now();
end $$;
grant execute on function public.bump_product_view(uuid) to anon, authenticated;

-- ── 3. Website can read the loyalty earn rate ────────────────────────────────
-- Single config row per org (points per ₹100 spent); the cart page reads it to
-- show "You'll earn +N points from this order". Balance reads stay RLS-guarded
-- to the owning customer via the existing loyalty_ledger policies.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'loyalty_rules_public') then
    create policy loyalty_rules_public on loyalty_rules
      for select to anon, authenticated using (true);
  end if;
end $$;

-- >>> 0023_website_cms_images.sql
-- ── 0023: Website CMS foundation — sections registry + image upload ──────────
-- (numbered 0023 because 0022_conversion_features.sql already claimed 0022)
--
-- Phase 1 of the "every block is controllable from the Website Controller"
-- work. Today only 1 of the 19 homepage blocks is editable (collection_banner),
-- and even that one cannot carry an image.
--
-- Part 1 — website_sections: one row per homepage block, so a whole section can
--          be hidden (enabled) and reordered (display_order), and can carry its
--          own heading / subheading / background image.
-- Part 2 — website_content gains key, icon, image_alt, parent_key and a second
--          CTA pair. `image_path` and `video_url` already existed (0009) but
--          were never exposed by the ERP form nor read by the site.
--          Also adds the MISSING delete policy: the ERP's "Delete" button has
--          been silently no-op'ing because 0009 only created select/insert/
--          update policies.
-- Part 3 — branches gains image_path / image_alt so store cards can show a photo
--          instead of the 🏪 emoji.
-- Part 4 — public `site-images` bucket for CMS imagery, at <org_id>/<uuid>.jpg,
--          same shape as product-images (0003) but write/delete gated on
--          is_admin() to match the wc_write policy.
-- Part 5 — seed all 18 section rows.
-- Part 6 — seed / tag every content row so the site renders byte-identically
--          once Phase 4 starts reading from the DB.
--
-- Idempotent: every CREATE is guarded, every seed uses ON CONFLICT.

-- ── Part 1: website_sections ─────────────────────────────────────────────────
create table if not exists website_sections (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null default public.current_org() references organizations(id),
  key           text not null,          -- 'hero','category_card','nav','footer',…
  title         text,                   -- section heading
  subtitle      text,                   -- section subheading
  image_path    text,                   -- section-level image (logo, hero bg, …)
  image_alt     text,
  bg_color      text,                   -- tailwind gradient classes
  cta_label     text,                   -- section-level "View All" link
  cta_link      text,
  enabled       boolean not null default true,
  display_order int not null default 0,
  created_at    timestamptz default now(),
  unique (org_id, key)
);
create index if not exists website_sections_order on website_sections (org_id, enabled, display_order);

alter table website_sections enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and policyname='ws_anon') then
    create policy ws_anon on website_sections for select to anon using (enabled);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and policyname='ws_staff') then
    create policy ws_staff on website_sections for select using (org_id = public.current_org());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and policyname='ws_write') then
    create policy ws_write on website_sections for insert with check (org_id = public.current_org() and public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and policyname='ws_update') then
    create policy ws_update on website_sections for update using (org_id = public.current_org() and public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and policyname='ws_delete') then
    create policy ws_delete on website_sections for delete using (org_id = public.current_org() and public.is_admin());
  end if;
end $$;

-- ── Part 2: website_content columns + missing delete policy ──────────────────
alter table website_content
  add column if not exists key         text,   -- stable id within its section
  add column if not exists icon        text,   -- emoji fallback when no image
  add column if not exists image_alt   text,   -- accessibility / SEO
  add column if not exists parent_key  text,   -- grouping (tile → card, link → column)
  add column if not exists cta2_label  text,   -- second CTA (hero has two)
  add column if not exists cta2_link   text;

-- Keeps seeds idempotent: keys are unique inside a section. Deliberately NOT a
-- partial index — ON CONFLICT (org_id, section, key) can only infer a partial
-- index if the predicate appears in the statement, and plain inserts have no
-- WHERE clause. Postgres treats NULLs as distinct, so pre-existing rows that
-- have no key yet remain unaffected.
create unique index if not exists website_content_key_uniq
  on website_content (org_id, section, key);
create index if not exists website_content_parent
  on website_content (org_id, section, parent_key, display_order);

-- 0009 created only select/insert/update — the ERP delete button therefore
-- matched zero rows and reported success. Add the missing policy.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and policyname='wc_delete') then
    create policy wc_delete on website_content
      for delete using (org_id = public.current_org() and public.is_admin());
  end if;
end $$;

-- ── Part 3: branches images ──────────────────────────────────────────────────
alter table branches
  add column if not exists image_path text,
  add column if not exists image_alt  text;

-- ── Part 4: site-images bucket ───────────────────────────────────────────────
insert into storage.buckets (id, name, public)
  values ('site-images', 'site-images', true) on conflict do nothing;

do $$
begin
  -- Public read: these render on the marketing site for anonymous visitors.
  if not exists (select 1 from pg_policies where schemaname='storage' and policyname='simg_read') then
    create policy simg_read on storage.objects for select using (bucket_id = 'site-images');
  end if;
  -- Write/delete: own org folder AND admin, matching wc_write on website_content.
  if not exists (select 1 from pg_policies where schemaname='storage' and policyname='simg_write') then
    create policy simg_write on storage.objects for insert with check (
      bucket_id = 'site-images'
      and (storage.foldername(name))[1] = public.current_org()::text
      and public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and policyname='simg_del') then
    create policy simg_del on storage.objects for delete using (
      bucket_id = 'site-images'
      and (storage.foldername(name))[1] = public.current_org()::text
      and public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and policyname='simg_upd') then
    create policy simg_upd on storage.objects for update using (
      bucket_id = 'site-images'
      and (storage.foldername(name))[1] = public.current_org()::text
      and public.is_admin());
  end if;
end $$;

-- ── Part 5: seed the 18 section rows ─────────────────────────────────────────
-- display_order follows the visual order of the live homepage.
insert into website_sections (org_id, key, title, subtitle, enabled, display_order) values
  ('00000000-0000-0000-0000-000000000001','announcement',   null,                                                                                null,   true,  1),
  ('00000000-0000-0000-0000-000000000001','site_logo',      null,                                                                                null,   true,  2),
  ('00000000-0000-0000-0000-000000000001','nav',            null,                                                                                null,   true,  3),
  ('00000000-0000-0000-0000-000000000001','hero',           null,                                                                                null,   true,  4),
  ('00000000-0000-0000-0000-000000000001','category_card',  null,                                                                                null,   true,  5),
  ('00000000-0000-0000-0000-000000000001','frame_finder',   'Find Your Perfect Frame',                                                           'Explore by shape, face shape, lifestyle or need', true, 6),
  ('00000000-0000-0000-0000-000000000001','best_seller',    'Best Sellers',                                                                     'Most loved frames by our customers',            true,  7),
  ('00000000-0000-0000-0000-000000000001','collection_banner', null,                                                                             null,   true,  8),
  ('00000000-0000-0000-0000-000000000001','lens_type',      'Smarter Vision Starts Here',                                                       'Specialised lenses for how you live today',     true,  9),
  ('00000000-0000-0000-0000-000000000001','lifestyle_chip', 'Frames for Your Life',                                                             null,                                              true, 10),
  ('00000000-0000-0000-0000-000000000001','feature_card',   null,                                                                                null,   true, 11),
  ('00000000-0000-0000-0000-000000000001','stores',         'Our Stores in Mogappair',                                                          null,                                              true, 12),
  ('00000000-0000-0000-0000-000000000001','promo',          null,                                                                                null,   true, 13),
  ('00000000-0000-0000-0000-000000000001','top_sunglasses', 'Top Sunglasses',                                                                   'Style meets protection',                          true, 14),
  ('00000000-0000-0000-0000-000000000001','ugc',            'Looks We Love From You',                                                           'Real customers. Real style. Tag @PowerEyesOpticals', true, 15),
  ('00000000-0000-0000-0000-000000000001','whatsapp_cta',   null,                                                                                null,   true, 16),
  ('00000000-0000-0000-0000-000000000001','footer',         null,                                                                                null,   true, 17),
  ('00000000-0000-0000-0000-000000000001','lenses_guide',   'Lens Guide',                                                                       null,                                              false, 99)
on conflict (org_id, key) do nothing;

-- Section-level "View All" links live on the section row (columns created in
-- the table definition above).
update website_sections set cta_label = 'View All Frames',  cta_link = '/eyeglasses'       where key = 'frame_finder';
update website_sections set cta_label = 'View All',         cta_link = '/eyeglasses'       where key = 'best_seller';
update website_sections set cta_label = 'View All Lenses',  cta_link = '/lenses'           where key = 'lens_type';
update website_sections set cta_label = 'View All',         cta_link = '/eyeglasses'       where key = 'lifestyle_chip';
update website_sections set cta_label = 'View All Stores',  cta_link = '/store-locator'    where key = 'stores';
update website_sections set cta_label = 'View All',         cta_link = '/sunglasses'       where key = 'top_sunglasses';
update website_sections set cta_label = 'View All',         cta_link = '/eyeglasses'       where key = 'category_card';

-- ── Part 6: content rows ─────────────────────────────────────────────────────
-- Existing rows are TAGGED (they already hold the right copy); new rows are
-- INSERTed. ON CONFLICT makes the whole file safe to re-run.

-- 6a. Announcement bar. The 0009 seed copy ("Free adjustments on all frames…")
--     never rendered — Header.tsx hardcodes the live text — so the row is
--     updated in place rather than duplicated.
update website_content set
  key           = 'info',
  title         = 'Mogappair East, Chennai · Your Family''s Vision Partner Since 1998',
  cta_label     = 'WhatsApp Support',
  cta_link      = 'https://wa.me/919840496404',
  display_order = 1,
  is_active     = true
where section = 'announcement' and key is null;

-- 6b. Logo block (header).
insert into website_content (org_id, section, key, title, badge, subtitle, icon, display_order, is_active)
values ('00000000-0000-0000-0000-000000000001','site_logo','main',
        'POWER EYES','OPTICALS','Since 1998 — Your Family''s Vision Partner','👁',1,true)
on conflict (org_id, section, key) do nothing;

-- 6c. Nav menu (9 items). The Eyeglasses mega-menu is parked in `body` as JSON
--     so it is not lost — Phase 6 wires it back up.
insert into website_content (org_id, section, key, title, cta_link, body, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','nav','nav_1','Eyeglasses','/eyeglasses',
   '[{"title":"By Shape","items":["Round","Square","Rectangle","Cat Eye","Aviator","Oval"]},{"title":"By Brand","items":["Ray-Ban","Vogue","Oakley","Titan","John Jacobs","Lenskart"]},{"title":"By Need","items":["Computer Glasses","Progressive","Reading","Kids Eyewear"]}]',1,true),
  ('00000000-0000-0000-0000-000000000001','nav','nav_2','Sunglasses','/sunglasses',null,2,true),
  ('00000000-0000-0000-0000-000000000001','nav','nav_3','Contact Lenses','/contact-lenses',null,3,true),
  ('00000000-0000-0000-0000-000000000001','nav','nav_4','Computer Glasses','/eyeglasses?kind=computer',null,4,true),
  ('00000000-0000-0000-0000-000000000001','nav','nav_5','Kids Eyewear','/eyeglasses?gender=kids',null,5,true),
  ('00000000-0000-0000-0000-000000000001','nav','nav_6','Lens & Coatings','/lenses',null,6,true),
  ('00000000-0000-0000-0000-000000000001','nav','nav_7','Offers','/offers',null,7,true),
  ('00000000-0000-0000-0000-000000000001','nav','nav_8','Eye Test','/eye-test',null,8,true),
  ('00000000-0000-0000-0000-000000000001','nav','nav_9','About Us','/about',null,9,true)
on conflict (org_id, section, key) do nothing;

-- 6d. Hero. Row 1 becomes the main hero (badge = eyebrow, cta2 = second button).
--     Row 2 keeps its 0009 slide copy but is deactivated so the page stays
--     visually identical (the live page is static, not a carousel). The floating
--     "Clearer Vision / Brighter Days" badge is a separate keyed row.
update website_content set
  key         = 'main',
  badge       = 'Since 1998',
  cta2_label  = 'Book Eye Test',
  cta2_link   = '/eye-test',
  image_alt   = 'Power Eyes Opticals storefront'
where section = 'hero' and key is null and display_order = 1;

update website_content set key = 'slide_2', is_active = false
where section = 'hero' and key is null and display_order = 2;

insert into website_content (org_id, section, key, title, subtitle, display_order, is_active)
values ('00000000-0000-0000-0000-000000000001','hero','badge',
        'Clearer Vision','Brighter Days',3,true)
on conflict (org_id, section, key) do nothing;

-- Hero feature chips (parent_key = 'main').
insert into website_content (org_id, section, key, parent_key, icon, title, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','hero','feature_1','main','👁️','Expert Eye Care',10,true),
  ('00000000-0000-0000-0000-000000000001','hero','feature_2','main','📋','Prescription Support',11,true),
  ('00000000-0000-0000-0000-000000000001','hero','feature_3','main','🏪','Real Stores E&W',12,true),
  ('00000000-0000-0000-0000-000000000001','hero','feature_4','main','👨‍👩‍👧','Family Vision ID',13,true)
on conflict (org_id, section, key) do nothing;

-- 6e. Category cards (4).
insert into website_content (org_id, section, key, title, subtitle, cta_link, icon, bg_color, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','category_card','eyeglasses','Eyeglasses','For everyday life','/eyeglasses','🕶️','from-blue-50 to-blue-100',1,true),
  ('00000000-0000-0000-0000-000000000001','category_card','sunglasses','Sunglasses','Style meets protection','/sunglasses','😎','from-amber-50 to-amber-100',2,true),
  ('00000000-0000-0000-0000-000000000001','category_card','kids','Kids Eyewear','Growing eyes, brighter tomorrows','/eyeglasses?gender=kids','👧','from-emerald-50 to-emerald-100',3,true),
  ('00000000-0000-0000-0000-000000000001','category_card','lenses','Lenses','Advanced vision for a better you','/lenses','🔬','from-violet-50 to-violet-100',4,true)
on conflict (org_id, section, key) do nothing;

-- 6f. "Find Your Perfect Frame" filter tabs (6). The site currently renders
--     these as inert buttons; keys make them addressable in Phase 4.
insert into website_content (org_id, section, key, title, cta_link, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','frame_finder','tab_shape',      'By Shape',      '/eyeglasses',             1,true),
  ('00000000-0000-0000-0000-000000000001','frame_finder','tab_face_shape', 'By Face Shape', '/eyeglasses',             2,true),
  ('00000000-0000-0000-0000-000000000001','frame_finder','tab_lifestyle',  'By Lifestyle',  '/eyeglasses',             3,true),
  ('00000000-0000-0000-0000-000000000001','frame_finder','tab_need',       'By Need',       '/eyeglasses',             4,true),
  ('00000000-0000-0000-0000-000000000001','frame_finder','tab_gender',     'By Gender',     '/eyeglasses',             5,true),
  ('00000000-0000-0000-0000-000000000001','frame_finder','tab_help',       'Help Me Choose','/help-me-choose',         6,true)
on conflict (org_id, section, key) do nothing;

-- 6g. Shape chips (8) — replaces the SHAPES const in apps/web/src/lib/types.ts.
--     cta_link preserves the exact href the current code builds (toLowerCase()).
insert into website_content (org_id, section, key, title, cta_link, icon, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','shape_chip','round',     'Round',     '/eyeglasses?shape=round',     '👓',1,true),
  ('00000000-0000-0000-0000-000000000001','shape_chip','square',    'Square',    '/eyeglasses?shape=square',    '👓',2,true),
  ('00000000-0000-0000-0000-000000000001','shape_chip','rectangle', 'Rectangle', '/eyeglasses?shape=rectangle', '👓',3,true),
  ('00000000-0000-0000-0000-000000000001','shape_chip','cat_eye',   'Cat Eye',   '/eyeglasses?shape=cat eye',   '👓',4,true),
  ('00000000-0000-0000-0000-000000000001','shape_chip','aviator',   'Aviator',   '/eyeglasses?shape=aviator',   '👓',5,true),
  ('00000000-0000-0000-0000-000000000001','shape_chip','geometric', 'Geometric', '/eyeglasses?shape=geometric', '👓',6,true),
  ('00000000-0000-0000-0000-000000000001','shape_chip','browline',  'Browline',  '/eyeglasses?shape=browline',  '👓',7,true),
  ('00000000-0000-0000-0000-000000000001','shape_chip','oval',      'Oval',      '/eyeglasses?shape=oval',      '👓',8,true)
on conflict (org_id, section, key) do nothing;

-- 6h. Best-seller filter tabs (2). Both currently render identically and do
--     nothing; keys let Phase 4 wire them to public_catalog.kind.
insert into website_content (org_id, section, key, title, cta_link, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','best_seller','tab_frame',   'Eyeglasses','/eyeglasses',  1,true),
  ('00000000-0000-0000-0000-000000000001','best_seller','tab_sunglass','Sunglasses','/sunglasses',  2,true)
on conflict (org_id, section, key) do nothing;

-- 6i. Collection banners — the 3 existing rows already match the live render,
--     so only keys are added.
update website_content set key = 'banner_new'         where section = 'collection_banner' and key is null and display_order = 1;
update website_content set key = 'banner_progressive' where section = 'collection_banner' and key is null and display_order = 2;
update website_content set key = 'banner_rx_sun'      where section = 'collection_banner' and key is null and display_order = 3;

-- 6j. Lens type cards (6) — replaces the LENS_TYPES const.
insert into website_content (org_id, section, key, title, subtitle, cta_link, bg_color, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','lens_type','blue_light',  'Blue Light',  'For screen & work',    '/lenses?type=blue_light',  'from-blue-900 to-blue-700',    1,true),
  ('00000000-0000-0000-0000-000000000001','lens_type','progressive', 'Progressive', 'All distances, one lens','/lenses?type=progressive','from-teal-800 to-teal-600',    2,true),
  ('00000000-0000-0000-0000-000000000001','lens_type','driving',     'Driving',     'Clearer & safer nights','/lenses?type=driving',     'from-slate-800 to-slate-700',  3,true),
  ('00000000-0000-0000-0000-000000000001','lens_type','photochromic','Photochromic','Indoor to outdoor',     '/lenses?type=photochromic','from-amber-800 to-amber-600',  4,true),
  ('00000000-0000-0000-0000-000000000001','lens_type','high_power',  'High Power',  'Expert solutions',      '/lenses?type=high_power',  'from-navy-800 to-navy-700',    5,true),
  ('00000000-0000-0000-0000-000000000001','lens_type','kids',        'Kids Lenses', 'Tough & safe',          '/lenses?type=kids',        'from-emerald-800 to-emerald-600',6,true)
on conflict (org_id, section, key) do nothing;

-- 6k. Lifestyle chips (8) — replaces the LIFESTYLE const.
insert into website_content (org_id, section, key, title, cta_link, icon, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','lifestyle_chip','office',   'Office',   '/eyeglasses?lifestyle=office',   '💼',1,true),
  ('00000000-0000-0000-0000-000000000001','lifestyle_chip','computer', 'Computer', '/eyeglasses?lifestyle=computer', '💻',2,true),
  ('00000000-0000-0000-0000-000000000001','lifestyle_chip','driving',  'Driving',  '/eyeglasses?lifestyle=driving',  '🚗',3,true),
  ('00000000-0000-0000-0000-000000000001','lifestyle_chip','travel',   'Travel',   '/eyeglasses?lifestyle=travel',   '✈️',4,true),
  ('00000000-0000-0000-0000-000000000001','lifestyle_chip','sports',   'Sports',   '/eyeglasses?lifestyle=sports',   '⚽',5,true),
  ('00000000-0000-0000-0000-000000000001','lifestyle_chip','everyday', 'Everyday', '/eyeglasses?lifestyle=everyday', '☀️',6,true),
  ('00000000-0000-0000-0000-000000000001','lifestyle_chip','kids',     'Kids',     '/eyeglasses?lifestyle=kids',     '🎒',7,true),
  ('00000000-0000-0000-0000-000000000001','lifestyle_chip','premium',  'Premium',  '/eyeglasses?lifestyle=premium',  '⭐',8,true)
on conflict (org_id, section, key) do nothing;

-- 6l. Feature cards: the two big panels, their 3 sub-tiles and the 4 checklist
--     items. bg_color stores which visual variant to render.
insert into website_content (org_id, section, key, title, subtitle, cta_label, cta_link, bg_color, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','feature_card','not_sure',
   'Not Sure What You Need?','Get expert guidance from our optometrists.',
   'Try EYES Consultation →','/help-me-choose','light',1,true),
  ('00000000-0000-0000-0000-000000000001','feature_card','family_vision',
   'Your Family''s Vision, All in One Place','Create a Vision ID for your entire family.',
   'Create Your Family Vision ID →','/my/vision-id','navy',2,true)
on conflict (org_id, section, key) do nothing;

insert into website_content (org_id, section, key, parent_key, icon, title, cta_link, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','feature_card','consult_online','not_sure','💻','Online Consultation','/help-me-choose',1,true),
  ('00000000-0000-0000-0000-000000000001','feature_card','consult_store', 'not_sure','🏪','In-Store Consultation','/store-locator',2,true),
  ('00000000-0000-0000-0000-000000000001','feature_card','upload_rx',     'not_sure','📋','Upload Prescription','/my/prescriptions',3,true)
on conflict (org_id, section, key) do nothing;

insert into website_content (org_id, section, key, parent_key, title, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','feature_card','chk_1','family_vision','Track prescriptions',1,true),
  ('00000000-0000-0000-0000-000000000001','feature_card','chk_2','family_vision','Set eye test reminders',2,true),
  ('00000000-0000-0000-0000-000000000001','feature_card','chk_3','family_vision','Manage family members',3,true),
  ('00000000-0000-0000-0000-000000000001','feature_card','chk_4','family_vision','Get personalised recommendations',4,true)
on conflict (org_id, section, key) do nothing;

-- 6m. "Book an Eye Test" promo banner (the `promo` section existed in the ERP
--     dropdown but had no rows and was never read by the site).
insert into website_content (org_id, section, key, title, subtitle, cta_label, cta_link, bg_color, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','promo','eye_test',
   'Book an Eye Test Today',
   'Professional eye care for you and your family at our Mogappair stores.',
   'Book Eye Test →','/eye-test','from-gold-500 to-gold-600',1,true)
on conflict (org_id, section, key) do nothing;

-- 6n. UGC gallery: 8 tiles + the "Show Us Your Style" tile. Tiles carry a
--     placeholder icon until real photos are uploaded (Phase 2 UI).
insert into website_content (org_id, section, key, title, icon, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','ugc','tile_1','Customer look 1','👓',1,true),
  ('00000000-0000-0000-0000-000000000001','ugc','tile_2','Customer look 2','👓',2,true),
  ('00000000-0000-0000-0000-000000000001','ugc','tile_3','Customer look 3','👓',3,true),
  ('00000000-0000-0000-0000-000000000001','ugc','tile_4','Customer look 4','👓',4,true),
  ('00000000-0000-0000-0000-000000000001','ugc','tile_5','Customer look 5','👓',5,true),
  ('00000000-0000-0000-0000-000000000001','ugc','tile_6','Customer look 6','👓',6,true),
  ('00000000-0000-0000-0000-000000000001','ugc','tile_7','Customer look 7','👓',7,true),
  ('00000000-0000-0000-0000-000000000001','ugc','tile_8','Customer look 8','👓',8,true),
  ('00000000-0000-0000-0000-000000000001','ugc','show_us','Show Us Your Style','📸',9,true)
on conflict (org_id, section, key) do nothing;

update website_content set subtitle = 'Tag @PowerEyesOpticals'
where section = 'ugc' and key = 'show_us';

-- 6o. Floating WhatsApp button.
insert into website_content (org_id, section, key, title, cta_link, icon, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','whatsapp_cta','float',
   'Chat on WhatsApp','https://wa.me/919840185186','💬',1,true)
on conflict (org_id, section, key) do nothing;

-- 6p. Footer. parent_key groups: 'brand' → contact rows, 'col_*' → column
--     links, 'trust' → badges, 'social' → social icons.
insert into website_content (org_id, section, key, title, badge, subtitle, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','footer','brand','POWER EYES','SINCE 1998',
   'Your Family''s Vision Partner. Expert eye care and premium eyewear for every generation.',1,true)
on conflict (org_id, section, key) do nothing;

insert into website_content (org_id, section, key, parent_key, icon, title, cta_link, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','footer','contact_addr','brand','map',
   '2/56 Velayapathi Salai, Mogappair East, Chennai – 600 037','https://maps.google.com/?q=2%2F56+Velayapathi+Salai+Mogappair+East+Chennai',1,true),
  ('00000000-0000-0000-0000-000000000001','footer','contact_phone','brand','phone',
   '98401 85186','tel:+919840185186',2,true),
  ('00000000-0000-0000-0000-000000000001','footer','contact_email','brand','mail',
   'powereyes.chennai@gmail.com','mailto:powereyes.chennai@gmail.com',3,true)
on conflict (org_id, section, key) do nothing;

insert into website_content (org_id, section, key, title, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','footer','col_shop',       'Shop',        10,true),
  ('00000000-0000-0000-0000-000000000001','footer','col_eye_care',   'Eye Care',    11,true),
  ('00000000-0000-0000-0000-000000000001','footer','col_my_account', 'My Account',  12,true),
  ('00000000-0000-0000-0000-000000000001','footer','col_support',    'Support',     13,true)
on conflict (org_id, section, key) do nothing;

insert into website_content (org_id, section, key, parent_key, title, cta_link, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','footer','lnk_shop_1','col_shop','Eyeglasses','/eyeglasses',1,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_shop_2','col_shop','Sunglasses','/sunglasses',2,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_shop_3','col_shop','Kids Eyewear','/eyeglasses?gender=kids',3,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_shop_4','col_shop','Contact Lenses','/contact-lenses',4,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_shop_5','col_shop','Lens Packages','/lenses',5,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_shop_6','col_shop','Accessories','/accessories',6,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_eye_1','col_eye_care','Book Eye Test','/eye-test',1,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_eye_2','col_eye_care','EYES Consultation','/help-me-choose',2,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_eye_3','col_eye_care','Upload Prescription','/my/prescriptions',3,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_eye_4','col_eye_care','Lens Guide','/lens-guide',4,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_eye_5','col_eye_care','Eye Care Blog','/blog',5,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_acct_1','col_my_account','My Power Eyes','/my',1,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_acct_2','col_my_account','Vision ID','/my/vision-id',2,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_acct_3','col_my_account','My Orders','/my/orders',3,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_acct_4','col_my_account','Track Order','/my/orders',4,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_acct_5','col_my_account','Loyalty Rewards','/my/loyalty',5,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_acct_6','col_my_account','Wishlist','/wishlist',6,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_sup_1','col_support','Store Locator','/store-locator',1,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_sup_2','col_support','Warranty & Repairs','/my/repairs',2,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_sup_3','col_support','Easy Returns','/returns',3,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_sup_4','col_support','FAQs','/faq',4,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_sup_5','col_support','Privacy Policy','/privacy',5,true),
  ('00000000-0000-0000-0000-000000000001','footer','lnk_sup_6','col_support','Terms of Service','/terms',6,true)
on conflict (org_id, section, key) do nothing;

insert into website_content (org_id, section, key, parent_key, title, icon, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','footer','trust_1','trust','100% Genuine Products','✓',1,true),
  ('00000000-0000-0000-0000-000000000001','footer','trust_2','trust','Prescription Verified','✓',2,true),
  ('00000000-0000-0000-0000-000000000001','footer','trust_3','trust','Free Adjustments','✓',3,true),
  ('00000000-0000-0000-0000-000000000001','footer','trust_4','trust','Easy Returns','✓',4,true),
  ('00000000-0000-0000-0000-000000000001','footer','trust_5','trust','Secure Payments','✓',5,true),
  ('00000000-0000-0000-0000-000000000001','footer','trust_6','trust','Dedicated Support','✓',6,true)
on conflict (org_id, section, key) do nothing;

insert into website_content (org_id, section, key, parent_key, title, cta_link, icon, display_order, is_active) values
  ('00000000-0000-0000-0000-000000000001','footer','social_instagram','social','Instagram','#','instagram',1,true),
  ('00000000-0000-0000-0000-000000000001','footer','social_facebook', 'social','Facebook', '#','facebook', 2,true),
  ('00000000-0000-0000-0000-000000000001','footer','social_youtube',  'social','YouTube',  '#','youtube',  3,true)
on conflict (org_id, section, key) do nothing;

-- >>> 0024_catalog_today_views.sql
-- ── 0024: expose product_view_counts on public_catalog ───────────────────────
--
-- 0022_conversion_features.sql created `product_view_counts` + the
-- `bump_product_view()` RPC, and apps/web already reads `p.today_views`
-- (ProductCard.tsx:18 → "👁 N people viewed this today"). But 0022 only ever
-- added `stock_qty` to the view, never `today_views` — so the field was always
-- undefined and the label could never render, no matter how many times the RPC
-- fired.
--
-- This appends `today_views` to the view (CREATE OR REPLACE may only append
-- columns, which is why it goes last, right after stock_qty).
--
-- The counter is read-only here: writes still go through bump_product_view(),
-- and pvc_public_read (0022) already lets anon read the table directly.

create or replace view public_catalog as
select p.id, p.org_id, p.kind, p.sku, b.name as brand, p.model, p.collection, p.gender, p.selling_price, p.mrp,
  p.power_eligible, p.featured, p.new_arrival, p.bestseller, p.short_desc, p.description, p.images, p.attrs,
  coalesce((select sum(s.qty) from stock s where s.product_id = p.id), 0) > 0 as in_stock,
  coalesce((select sum(s.qty) from stock s where s.product_id = p.id), 0)::int as stock_qty,
  coalesce(v.today_views, 0)::int as today_views
from products p
  left join brands b on b.id = p.brand_id
  left join product_view_counts v on v.product_id = p.id
where p.visible_on_website and p.status = 'active';

grant select on public_catalog to anon, authenticated;

-- >>> 0025_shape_chip_section.sql
-- ── 0025: register the missing `shape_chip` section ─────────────────────────
--
-- 0023 seeded 18 website_sections rows, but website_content spans 17 section
-- keys and `shape_chip` (the 8 frame-shape buttons) was never given a row.
-- Consequences before this fix:
--   * the ERP Homepage tab fell back to appending it after `footer`
--     (view.tsx sectionKeys), so it sat in the wrong place
--   * it had no row in the Sections tab — could not be hidden or reordered
--   * the public site had no `enabled` flag for it, so it could never be turned
--     off even though every other block could
--
-- It is inserted directly AFTER `frame_finder`, because on the live page the
-- shape grid sits inside the "Find Your Perfect Frame" band. Position is
-- computed from frame_finder's current display_order rather than a literal, so
-- this stays correct even after someone has reordered sections in the ERP.
--
-- `title` is deliberately NULL: that block renders no heading (the heading
-- belongs to frame_finder). Seeding a title would offer the operator a field
-- in the ERP that does nothing on the site.
--
-- Idempotent: the whole body only runs when the row is absent.
--
-- org_id is hardcoded rather than taken from public.current_org(): that
-- function reads the request JWT and is NULL when a migration runs, which
-- aborted the first attempt of this file with a not-null violation. 0023 seeds
-- the same way.

do $$
declare ff_order int;
begin
  if exists (select 1 from website_sections where key = 'shape_chip') then
    return; -- already registered
  end if;

  select display_order into ff_order from website_sections where key = 'frame_finder';
  ff_order := coalesce(ff_order, 6);

  insert into website_sections (org_id, key, title, subtitle, enabled, display_order)
  values ('00000000-0000-0000-0000-000000000001', 'shape_chip', null, null, true, ff_order + 1);

  -- Make room: everything currently after frame_finder moves down one.
  -- (lenses_guide at 99 shifts to 100 — correct, it is also after frame_finder.)
  update website_sections
     set display_order = display_order + 1
   where display_order > ff_order
     and key <> 'shape_chip';
end $$;

-- >>> 0026_settings_system.sql
-- 0026_settings_system.sql
-- Settings system: DB-driven WhatsApp message templates, settings-driven code
-- prefixes, and a public read view for the website (contact/analytics).

-- ── 1. Message templates ─────────────────────────────────────────────────────
-- body_staff = warm, full version staff send personally via wa.me
-- body_auto  = short version for automations / quick sends
-- meta_template = approved Meta WhatsApp template name (API automations)
create table if not exists message_templates (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null default public.current_org() references organizations(id),
  key           text not null,
  category      text not null default 'general',
  name          text not null,
  body_auto     text not null,
  body_staff    text not null,
  meta_template text,
  variables     text[] not null default '{}',
  sort_order    int not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now(),
  unique (org_id, key)
);
alter table message_templates enable row level security;
drop policy if exists mt_select on message_templates;
drop policy if exists mt_insert on message_templates;
drop policy if exists mt_update on message_templates;
drop policy if exists mt_delete on message_templates;
create policy mt_select on message_templates for select using (org_id = public.current_org());
create policy mt_insert on message_templates for insert with check (org_id = public.current_org() and public.is_admin());
create policy mt_update on message_templates for update using (org_id = public.current_org() and public.is_admin());
create policy mt_delete on message_templates for delete using (org_id = public.current_org() and public.is_admin());

-- Seeds — the standardised Power Eyes brand template set (customer texts verbatim;
-- [Mogappair West / Mogappair East] normalised to [Store], internal placeholders
-- cleaned to [Detail]/[Date]/[Next Action]). Short auto versions composed to match.
insert into message_templates (org_id, key, category, name, body_auto, body_staff, meta_template, variables, sort_order) values

('00000000-0000-0000-0000-000000000001','welcome','onboarding','New customer — Welcome',
$$Hi [Name] 👋 Welcome to the *Power Eyes family!* 💙 We’re always just a message away — for eyewear, adjustments, repairs or anything at all. — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

A warm welcome to the *Power Eyes family!* 💙

We’ve been caring for families and their vision since 1998, and we’re really happy to have you with us. ❤️

For us, it’s not just about glasses — it’s about *understanding what you need and being there for you whenever you need us.* 🤝

From choosing the right eyewear to adjustments, repairs, and after-sales support, *we’re always just a message away.* 😊

Thank you for choosing *Power Eyes Opticals.* We look forward to being your family’s *vision partner for many years to come!* 👓💙

— *Team Power Eyes Opticals*$$,
null, array['Name'], 10),

('00000000-0000-0000-0000-000000000001','order_confirmed','order','Order confirmed',
$$Hi [Name] 👋 Your order for *[Item]* is confirmed! 🎉 We’re getting everything ready with care. — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

Your order for *[Item]* is confirmed! 🎉👓

Our team is getting everything ready with care, and we’ll keep you updated along the way.

Thank you for trusting *Power Eyes Opticals* with your vision. 💙

We’re happy to have you as part of the *Power Eyes family!* 🤝

— *Team Power Eyes Opticals*$$,
'power_eyes_order_confirmed', array['Name','Item'], 20),

('00000000-0000-0000-0000-000000000001','order_in_progress','order','Order in progress',
$$Hi [Name] 👋 Quick update — your *[Item]* is being crafted at our workshop. ✂️ We’ll message you the moment it’s ready! 💙 — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋

Just a quick update on your glasses. 😊

Your *[Item]* is currently being crafted at our workshop. ✂️👓

Our team is carefully working on every detail to make sure everything is just right for you.

We’ll let you know the moment your glasses are ready! 💙

Thank you for your patience and for being part of the *Power Eyes family.* 😊

— *Team Power Eyes Opticals*$$,
null, array['Name','Item'], 30),

('00000000-0000-0000-0000-000000000001','order_qc','order','Final quality check',
$$Hi [Name] 👋 Good news — your *[Item]* is almost ready and going through final quality check. ✨ We’ll let you know when it’s ready for pickup. 💙 — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

Good news — your glasses are almost ready! 👓✨

Your *[Item]* is now going through our final quality check to make sure everything is just right before we hand them over to you.

We’ll message you as soon as they’re ready for pickup. 💙

Thank you for choosing *Power Eyes Opticals!*

— *Team Power Eyes Opticals*$$,
null, array['Name','Item'], 40),

('00000000-0000-0000-0000-000000000001','order_ready','order','Ready for pickup',
$$Great news, [Name]! 🎉 Your *[Item]* is ready for pickup at our *[Store]* store. 👓 Drop by anytime during store hours. — *Team Power Eyes Opticals*$$,
$$Great news, [Name]! 🎉😊

Your *[Item]* is ready and waiting for you at our *[Store]* store. 👓💙

You can drop by anytime during our store hours, and we’ll have everything ready for you.

We can’t wait to see you and get your new glasses fitted perfectly! 🤝

See you soon! 😊

— *Team Power Eyes Opticals*$$,
'power_eyes_order_ready', array['Name','Item','Store'], 50),

('00000000-0000-0000-0000-000000000001','order_delivered','order','Order delivered',
$$Hi [Name] 👋 Hope you’re loving your new glasses! 👓 Need an adjustment or have any questions? Just message us — we’re always here. 💙 — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

Hope you’re loving your new glasses! 👓✨

Thank you for choosing *Power Eyes Opticals* and trusting us with your vision. It truly means a lot to us. 💙

If you need an adjustment, have any questions, or feel that something isn’t quite right, just message us — *we’re always here to help.* 🤝

Welcome to the *Power Eyes family!* ❤️

— *Team Power Eyes Opticals*$$,
'power_eyes_order_delivered', array['Name'], 60),

('00000000-0000-0000-0000-000000000001','order_cancelled','order','Order cancelled',
$$Hi [Name] 👋 Your order *[Code]* has been cancelled. Online refunds take 5–7 business days. Need help? Just reply here. 💙 — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

Your order *[Code]* has been cancelled. 🙏

If you paid online, your refund will be processed within 5–7 business days.

If you’d like any help at all — a different pair, a reorder, or just advice — we’re always here. 💙

— *Team Power Eyes Opticals*$$,
'power_eyes_order_cancelled', array['Name','Code'], 65),

('00000000-0000-0000-0000-000000000001','repair_received','repair','Repair received',
$$Hi [Name] 👋 We’ve received your *[Item]* for repair. 🙏 Our workshop team will take good care of it — we’ll update you with a timeline soon. 💙 — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

We’ve received your *[Item]* for repair. 🙏

Don’t worry — our workshop team will take good care of it and do their best to get it back to you in great shape. 🔧👓

We’ll update you as soon as we have an estimated timeline.

Thank you for trusting *Power Eyes Opticals* with your eyewear. 💙

— *Team Power Eyes Opticals*$$,
null, array['Name','Item'], 70),

('00000000-0000-0000-0000-000000000001','repair_in_progress','repair','Repair in progress',
$$Hi [Name] 👋 Your *[Item]* repair is underway at our workshop. 🔧 We’ll keep you posted! 💙 — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋

Just a quick update on your *[Item]*. 😊

Your repair is currently underway at our workshop. 🔧👓

Our team is taking care to make sure the repair is done properly before it comes back to you.

Thank you for your patience and for trusting us with your eyewear. 💙

We’ll keep you posted!

— *Team Power Eyes Opticals*$$,
null, array['Name','Item'], 80),

('00000000-0000-0000-0000-000000000001','repair_ready','repair','Repair ready',
$$Good news, [Name]! 🎉 Your repaired *[Item]* is ready for pickup at our *[Store]* store. 👓 See you soon! — *Team Power Eyes Opticals*$$,
$$Good news, [Name]! 🎉😊

Your repaired *[Item]* is ready for pickup at our *[Store]* store. 👓💙

Drop by whenever it’s convenient for you — we’ll have everything ready.

See you soon! 😊

— *Team Power Eyes Opticals*$$,
null, array['Name','Item','Store'], 90),

('00000000-0000-0000-0000-000000000001','post_purchase','after_sales','Post-purchase check-in (3–7 days after delivery)',
$$Hi [Name] 👋 Just checking in from the *Power Eyes family.* 💙 How are you getting along with your new glasses? If you need anything, just drop us a message. — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

Just checking in from the *Power Eyes family.* 💙

How are you getting along with your new glasses? 👓

We hope you’re comfortable and enjoying them!

If you need an adjustment, have a question, or feel that anything isn’t quite right, just drop us a message.

*Your comfort matters to us.* 🤝

— *Team Power Eyes Opticals*$$,
null, array['Name'], 100),

('00000000-0000-0000-0000-000000000001','adjustment_reminder','after_sales','Adjustment / service reminder',
$$Hi [Name] 👋 A little reminder — if your glasses ever feel loose or need an adjustment, don’t hesitate to visit us. 👓 *We’re here whenever you need us.* — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

A little reminder from your friends at *Power Eyes Opticals.* 💙

If your glasses ever feel loose, uncomfortable, or need a small adjustment, don’t hesitate to visit us. 👓

*You don’t have to wait until your next purchase — we’re here whenever you need us.* 🤝

We’re always happy to help!

— *Team Power Eyes Opticals*$$,
null, array['Name'], 110),

('00000000-0000-0000-0000-000000000001','feedback','feedback','Customer feedback',
$$Hi [Name] 👋 We hope you’re enjoying your glasses! ✨ We’d love to know: *How was your experience with us?* 💙 Your feedback helps our team improve. — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

We hope you’re enjoying your glasses! 👓✨

At *Power Eyes Opticals*, we’re always looking for ways to serve our customers better.

We’d love to know:

*How was your experience with us?* 💙

Your feedback helps our team improve and helps us understand what we’re doing right.

Thank you for being part of the *Power Eyes family!* ❤️

— *Team Power Eyes Opticals*$$,
null, array['Name'], 120),

('00000000-0000-0000-0000-000000000001','welcome_back','relationship','Welcome back (returning customer)',
$$Hi [Name]! 👋 *Welcome back to the Power Eyes family!* ❤️ Whether it’s a new pair, updated lenses or a quick adjustment — we’re happy to help. — *Team Power Eyes Opticals*$$,
$$Hi [Name]! 👋😊

*Welcome back to the Power Eyes family!* ❤️👓

It’s always wonderful to see you again.

Whether you’re looking for a new pair, updating your lenses, or simply need a quick adjustment, we’re happy to help. 🤝

Thank you for continuing to trust *Power Eyes Opticals* with your vision. 💙

We’re always here for you and your family!

— *Team Power Eyes Opticals*$$,
null, array['Name'], 130),

('00000000-0000-0000-0000-000000000001','referral','relationship','Family member / referral',
$$Hi [Name] 👋 A warm welcome to the *Power Eyes family!* ❤️ And a special thank you to *[Existing Customer Name]* for bringing you to us! 🤝 — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

A warm welcome to the *Power Eyes family!* ❤️👓

We’re happy to be taking care of your eyewear, just like we’ve been doing for families since 1998.

And a special thank you to *[Existing Customer Name]* for bringing you to us! 🤝

Whenever you or your family need us — whether it’s a new pair, an adjustment, a repair, or simply some advice — *we’re always here to help.* 💙

Welcome to the family! 😊

— *Team Power Eyes Opticals*$$,
null, array['Name','Existing Customer Name'], 140),

('00000000-0000-0000-0000-000000000001','anniversary','relationship','Customer anniversary',
$$Hi [Name] 👋 A little message from the *Power Eyes family* today. 💙 Thank you for letting us be part of your eyewear journey — here’s to many more years of caring for your vision! 🤝 — *Team Power Eyes Opticals*$$,
$$Hi [Name] 👋😊

A little message from the *Power Eyes family* today. 💙

Thank you for choosing us and allowing us to be part of your eyewear journey.

Since 1998, we’ve believed that customers aren’t just customers — *they become part of our family.* ❤️👓

We truly appreciate your continued trust and support.

Here’s to many more years of taking care of your vision! 🤝😊

— *Team Power Eyes Opticals*$$,
null, array['Name'], 150),

('00000000-0000-0000-0000-000000000001','internal_followup','staff','Internal follow-up (staff only)',
E'*INTERNAL FOLLOW-UP* 🔔\n\nCustomer: [Name]\nAwaiting reply regarding:\n[Detail]\n\nLast contact: [Date]\n\nNext action:\n[Next Action]\n\nPlease follow up with the customer.',
E'*INTERNAL FOLLOW-UP* 🔔\n\nCustomer: [Name]\nAwaiting reply regarding:\n[Detail]\n\nLast contact: [Date]\n\nNext action:\n[Next Action]\n\nPlease follow up with the customer.',
null, array['Name','Detail','Date','Next Action'], 160),

('00000000-0000-0000-0000-000000000001','rx_share','documents','Prescription share',
$$Hi [Name] 👋 Your prescription [Rx Code] from Power Eyes Opticals is ready and valid till [Valid Till]. View it anytime: [Link] 💙$$,
$$Hi [Name] 👋😊

Here’s your prescription from *Power Eyes Opticals.* 📋👓

*Prescription:* [Rx Code]
*Valid till:* [Valid Till]

You can view and download it anytime from your Power Eyes account:
[Link]

Take care of those eyes! 💙

— *Team Power Eyes Opticals*$$,
null, array['Name','Rx Code','Valid Till','Link'], 170),

('00000000-0000-0000-0000-000000000001','appointment_reminder','appointments','Appointment reminder',
$$Hi [Name] 👋 Reminder: your *[Type]* appointment at Power Eyes Opticals is on *[Date]* at *[Time]*. Please arrive 5 minutes early. 📅$$,
$$Hi [Name] 👋

Just a friendly reminder of your *[Type]* appointment at Power Eyes Opticals on *[Date]* at *[Time]*. 📅

Please arrive 5 minutes early — we’ll be ready for you!

See you soon! 😊

— *Team Power Eyes Opticals*$$,
null, array['Name','Type','Date','Time'], 180),

('00000000-0000-0000-0000-000000000001','appointment_confirmed','appointments','Appointment confirmed',
$$Hi [Name] 👋 Your eye test at Power Eyes Opticals is confirmed for *[Date]* at *[Time]*. 📅 Please arrive 5 minutes early — the test is completely free. 💙$$,
$$Hi [Name] 👋😊

Your eye test at *Power Eyes Opticals* is confirmed! ✅

📅 *Date:* [Date]
🕐 *Time:* [Time]
📍 *Store:* [Store]

Please arrive 5 minutes early — the test takes 20–30 minutes and is completely free.

Need to reschedule? Just message us. 💙

— *Team Power Eyes Opticals*$$,
'power_eyes_appt_confirmed', array['Name','Date','Time','Store'], 190),

('00000000-0000-0000-0000-000000000001','quotation_share','sales','Quotation share',
$$Hi [Name] 👋 Your quotation [Code] from Power Eyes Opticals is ready — [Amount], valid till [Valid Till]. Any questions? Just reply here. 💙$$,
$$Hi [Name] 👋😊

Here’s your quotation *[Code]* from Power Eyes Opticals for *[Amount]*, valid till *[Valid Till]*. 📋

Take your time to look it over — and if you have any questions, or would like to see a few more options, we’re just a message away. 💙

— *Team Power Eyes Opticals*$$,
null, array['Name','Code','Amount','Valid Till'], 200),

('00000000-0000-0000-0000-000000000001','balance_due','finance','Balance due reminder',
$$Hi [Name] 👋 A balance of [Balance] is pending on order [Code] at Power Eyes Opticals. You can pay at any of our stores. 💙$$,
$$Hi [Name] 👋😊

A gentle reminder that a balance of *[Balance]* is pending on your order *[Code]* at Power Eyes Opticals. 💙

You can pay at any of our stores — or let us know if you’d like a payment link.

Thank you! 🤝

— *Team Power Eyes Opticals*$$,
null, array['Name','Code','Balance'], 210),

('00000000-0000-0000-0000-000000000001','rx_expiry','automation','Prescription expiry reminder',
$$Hi [Name] 👋 Your Power Eyes prescription expires in *[Days] days* (on *[Expiry Date]*). Book your free eye test: [Link] 💙$$,
$$Hi [Name] 👋😊

A little reminder from *Power Eyes Opticals* — your prescription expires in *[Days] days*, on *[Expiry Date]*. 📋

An up-to-date prescription gives you sharper vision and helps us spot any changes early.

Book your free eye test here: [Link] 📅

— *Team Power Eyes Opticals*$$,
'power_eyes_rx_expiry', array['Name','Days','Expiry Date','Link'], 220),

('00000000-0000-0000-0000-000000000001','birthday','automation','Birthday offer',
$$Happy Birthday [Name]! 🎂 Celebrate with *[Discount] off* your next purchase at Power Eyes Opticals. Use code: *[Coupon]* — valid till [Expiry]. 🎉$$,
$$Happy Birthday, [Name]! 🎂🎉

A little gift from the *Power Eyes family* to celebrate you — *[Discount] off* your next purchase. 💙

Use code: *[Coupon]*
Valid till: [Expiry]

Shop for a fresh new look, or visit us at the store — we’d love to help you pick something special!

— *Team Power Eyes Opticals*$$,
'power_eyes_birthday_offer', array['Name','Discount','Coupon','Expiry'], 230),

('00000000-0000-0000-0000-000000000001','cart_recovery','automation','Abandoned cart recovery',
$$Hi [Name] 👋 You left *[Item]* in your bag at Power Eyes Opticals. Your selection is saved — complete your order before it goes out of stock: [Cart Link] 💙$$,
$$Hi [Name] 👋😊

Just letting you know — your *[Item]* is still waiting in your bag at *Power Eyes Opticals.* 👓

Your selection is saved, but stock moves fast. Complete your order here: [Cart Link]

Need help choosing lenses or frames? We’re just a message away. 💙

— *Team Power Eyes Opticals*$$,
'power_eyes_cart_recovery', array['Name','Item','Cart Link'], 240),

('00000000-0000-0000-0000-000000000001','reorder_reminder','automation','Reorder reminder',
$$Hi [Name] 👋 It’s been *[Months] months* since your last visit for *[Product]*. Time for a check-up? We’d love to see you! 👓$$,
$$Hi [Name] 👋😊

It’s been *[Months] months* since we last saw you for your *[Product]* — and we were thinking of you! 💙

A fresh check-up keeps your vision sharp — and it’s a lovely excuse to visit the *Power Eyes family* again. 👓

Book your free eye test or just drop by — we’d love to see you!

— *Team Power Eyes Opticals*$$,
'power_eyes_reorder_reminder', array['Name','Product','Months'], 250)

on conflict (org_id, key) do nothing;

-- ── 2. Settings-driven code prefixes ─────────────────────────────────────────
-- code_prefixes is a JSONB object in org_settings, e.g.
--   {"customer":"CUS-","repair":"REP-","sku_frame":"FRM-", ...}
-- Unknown/blank entries fall back to the prefix the caller passes.
create or replace function public.next_code(p_org uuid, p_key text, p_prefix text) returns text
language plpgsql security definer set search_path = public as $$
declare n int; v_prefix text;
begin
  select case when jsonb_typeof(value) = 'object' then nullif(value ->> p_key, '') end
    into v_prefix
    from org_settings
    where org_id = p_org and key = 'code_prefixes';
  v_prefix := coalesce(v_prefix, p_prefix);
  insert into counters(org_id,key,value) values (p_org,p_key,1)
  on conflict (org_id,key) do update set value = counters.value + 1 returning value into n;
  return v_prefix || lpad(n::text, 4, '0');
end $$;

-- ── 3. Public site settings (read by the website) ─────────────────────────────
-- org_settings RLS blocks anon (current_org() is NULL), so expose the handful of
-- public-safe keys through a view (executes with owner rights → bypasses RLS).
create or replace view public.public_site_settings as
  select key, value
  from public.org_settings
  where org_id = '00000000-0000-0000-0000-000000000001'
    and key in ('whatsapp_number', 'instagram', 'analytics_id');
grant select on public.public_site_settings to anon, authenticated;

-- >>> 0027_branch_media.sql
-- 0027: branch photo + Google Maps embed for branches
--
-- image_path / image_alt — public storage path (+ alt text) in the existing
--              `site-images` bucket (<org_id>/<uuid>.jpg), uploaded via the ERP
--              ImageField. The website homepage's stores section and the store
--              locator already read these columns.
-- map_embed  — a VALIDATED Google Maps embed URL (https://www.google.com/maps…).
--              The ERP normalises whatever the admin pastes (embed <iframe> HTML,
--              a Maps link, or a plain address) down to a single URL before saving,
--              so raw HTML is never stored or rendered.

alter table branches add column if not exists image_path text;
alter table branches add column if not exists image_alt  text;
alter table branches add column if not exists map_embed  text;
comment on column branches.image_path is 'Public storage path in site-images bucket: <org_id>/<uuid>.jpg';
comment on column branches.image_alt  is 'Alt text for the branch photo';
comment on column branches.map_embed  is 'Validated Google Maps embed URL (https://www.google.com/maps…); never raw HTML';

-- >>> 0028_data_integrity_fixes.sql
-- ── 0028: Data-integrity fixes — every constraint failure reads like English ──
--
-- Method: every CHECK constraint in `public` was pulled from pg_constraint and
-- compared, one by one, against every app code path that writes to that table
-- (`.insert` / `.update` / `.upsert` / `.rpc` across apps/erp + apps/web, plus
-- every trigger-invoked RPC). Most writers are already guarded by zod enums or
-- clamped inputs; three are not. Those three, plus the message users actually
-- see, are fixed here.
--
-- Applied migrations are never edited — 0001 / 0002 / 0003 are left untouched
-- and superseded by this file.
--
--   1. customers.gender rejected 'other', but apps/web/src/app/my/profile has
--      always offered an "Other" option, so saving a profile blew up with
--      `new row for relation "customers" violates check constraint
--      "customers_gender_check"`.
--
--   2. stock — reported as `new row for relation "stock" violates check
--      constraint "stock_qty_check"`. apply_movement() wrote the new qty
--      straight into `stock`, so ANY movement below zero surfaced as raw
--      Postgres: a negative adjustment on a branch with no stock row yet, a
--      damage/write-off larger than on-hand, or two tills selling the last
--      unit at the same moment. Owner decision: stock still never goes
--      negative — the rule is kept, the wording is not.
--
--   3. prescriptions — od_axis / os_axis are the only Rx columns with a range
--      check, and sph/cyl/add overflow numeric(4,2) (|x| > 99.99) and pd
--      overflows numeric(4,1). Two writers send unclamped free text:
--      QuickCustomer.tsx and appointments/examination-actions.ts (the other
--      three writers — prescriptions/view.tsx, sales/rx-drawer.tsx and the OCR
--      route — already clamp 0..180). Failures read as
--      `prescriptions_od_axis_check` violations or `numeric field overflow`.
--
-- Every range added here is exactly the range the existing constraint/typmod
-- already enforced, so the new triggers can never reject a row that exists.

-- ── Fix 1: customers.gender accepts 'other' ──────────────────────────────────
alter table customers drop constraint if exists customers_gender_check;
alter table customers add constraint customers_gender_check
  check (gender is null or gender in ('male', 'female', 'other'));

-- ── Fix 2: stock — keep "never negative", stop saying "check constraint" ─────
-- Locks the on-hand row first, so two movements for the same product+branch
-- serialise on that lock instead of both reading the same quantity and racing
-- past the check. The BEFORE-write raise is what makes the message ours: the
-- stock_qty_check constraint stays as the backstop for anything that writes
-- around this trigger.
create or replace function public.apply_movement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_cur int;
  v_new int;
begin
  select qty into v_cur
    from stock
   where branch_id = new.branch_id and product_id = new.product_id
     for update;

  if not found then
    if new.delta < 0 then
      raise exception 'Not enough stock: this branch has no stock record for this item yet, so its quantity cannot be reduced by %.', abs(new.delta);
    end if;
    insert into stock (org_id, branch_id, product_id, qty)
    values (new.org_id, new.branch_id, new.product_id, new.delta)
    on conflict (branch_id, product_id) do update set qty = stock.qty + new.delta;
    -- A concurrent movement can land between the SELECT and the INSERT above;
    -- re-read so any shortfall is still reported in these words, not the
    -- constraint's.
    select qty into v_new
      from stock
     where branch_id = new.branch_id and product_id = new.product_id;
    if v_new < 0 then
      raise exception 'Not enough stock: this change would leave % on hand.', v_new;
    end if;
  else
    v_new := v_cur + new.delta;
    if v_new < 0 then
      raise exception 'Not enough stock: % on hand at this branch; this change would take it to %. Stock cannot go below zero.',
        v_cur, v_new;
    end if;
    update stock set qty = v_new
     where branch_id = new.branch_id and product_id = new.product_id;
  end if;
  return new;
end $$;

-- ── Fix 3: prescriptions — friendly axis / magnification / PD errors ─────────
create or replace function public.prescriptions_check_values() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.od_axis is not null and new.od_axis not between 0 and 180 then
    raise exception 'Right eye (OD) axis must be between 0 and 180 — got %.', new.od_axis;
  end if;
  if new.os_axis is not null and new.os_axis not between 0 and 180 then
    raise exception 'Left eye (OS) axis must be between 0 and 180 — got %.', new.os_axis;
  end if;
  if new.od_sph is not null and new.od_sph not between -99.99 and 99.99 then
    raise exception 'Right eye (OD) SPH is out of range (−99.99 to +99.99) — got %.', new.od_sph;
  end if;
  if new.os_sph is not null and new.os_sph not between -99.99 and 99.99 then
    raise exception 'Left eye (OS) SPH is out of range (−99.99 to +99.99) — got %.', new.os_sph;
  end if;
  if new.od_cyl is not null and new.od_cyl not between -99.99 and 99.99 then
    raise exception 'Right eye (OD) CYL is out of range (−99.99 to +99.99) — got %.', new.od_cyl;
  end if;
  if new.os_cyl is not null and new.os_cyl not between -99.99 and 99.99 then
    raise exception 'Left eye (OS) CYL is out of range (−99.99 to +99.99) — got %.', new.os_cyl;
  end if;
  if new.od_add is not null and new.od_add not between -99.99 and 99.99 then
    raise exception 'Right eye (OD) ADD is out of range (−99.99 to +99.99) — got %.', new.od_add;
  end if;
  if new.os_add is not null and new.os_add not between -99.99 and 99.99 then
    raise exception 'Left eye (OS) ADD is out of range (−99.99 to +99.99) — got %.', new.os_add;
  end if;
  if new.pd_far is not null and new.pd_far not between -999.9 and 999.9 then
    raise exception 'Distance PD is out of range (−999.9 to +999.9) — got %.', new.pd_far;
  end if;
  if new.pd_near is not null and new.pd_near not between -999.9 and 999.9 then
    raise exception 'Near PD is out of range (−999.9 to +999.9) — got %.', new.pd_near;
  end if;
  return new;
end $$;

drop trigger if exists trg_rx_values on prescriptions;
create trigger trg_rx_values before insert or update on prescriptions
  for each row execute function prescriptions_check_values();

-- >>> 0029_purchase_stock_posting.sql
-- Purchase invoice stock posting
alter table purchase_invoices
  add column if not exists stock_posted_at timestamptz;

-- Allow lines to carry a product_id (jsonb, no schema change needed, documented here).
comment on column purchase_invoices.lines is 'Array of {description, hsn, qty, rate, tax_pct, product_id?}. When product_id is set, receiving the invoice posts a stock movement.';
comment on column purchase_invoices.stock_posted_at is 'Timestamp when stock was received against this invoice (idempotency guard).';
