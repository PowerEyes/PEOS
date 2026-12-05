-- 20270302000100: Homepage redesign sections & content + customer/staff push broadcast support.
-- Idempotent: safe to run multiple times; existing orgs get new section rows without overwriting customized content.

-- 1. Seed new homepage sections into `website_sections` for every existing org
--    and update display_order so the homepage matches the structured layout:
--    announcement -> site_logo -> nav -> hero -> category_card -> promo_grid_1 ->
--    best_seller -> promo_grid_2 -> trust_bar -> kids_banner -> promo_grid_3 ->
--    shape_chip -> brand_showcase -> stores -> promo -> footer -> whatsapp_cta
do $$
declare
  v_org uuid;
begin
  for v_org in select id from public.organizations loop
    insert into public.website_sections (org_id, key, title, subtitle, cta_label, cta_link, enabled, display_order)
    values
      (v_org, 'promo_grid_1', 'Featured Collections', null, null, null, true, 5),
      (v_org, 'promo_grid_2', 'Defense & Designer', null, null, null, true, 7),
      (v_org, 'trust_bar', 'Why Choose Us', null, null, null, true, 8),
      (v_org, 'kids_banner', 'Kids Eyewear', 'Safe. Stylish. Durable.', 'Shop Now', '/kids', true, 9),
      (v_org, 'promo_grid_3', 'Everyday & Computer', null, null, null, true, 10),
      (v_org, 'brand_showcase', 'Premium Brands You Trust', 'International labels. Authentic products.', 'Shop Now', '/shop', true, 12)
    on conflict (org_id, key) do nothing;

    -- Ensure category_card, shape_chip, best_seller, stores, promo exist
    insert into public.website_sections (org_id, key, title, subtitle, cta_label, cta_link, enabled, display_order)
    values
      (v_org, 'category_card', 'Shop by Category', null, null, null, true, 4),
      (v_org, 'best_seller', 'Best Sellers', 'Customer favourites, handpicked for you.', 'View All', '/eyeglasses?sort=bestseller', true, 6),
      (v_org, 'shape_chip', 'Shop by Frame Shape', 'Find the style that suits you best.', 'View All', '/eyeglasses', true, 11),
      (v_org, 'stores', 'Visit Our Store', 'Wide range. Expert guidance. Personalized service.', 'Get Directions', '/store-locator', true, 13),
      (v_org, 'promo', 'Vision For All', 'Professional eye care for the whole family.', 'Book Eye Test', '/eye-test', true, 14)
    on conflict (org_id, key) do nothing;

    -- Seed default website_content rows for new sections if none exist yet
    if not exists (select 1 from public.website_content where org_id = v_org and section = 'promo_grid_1') then
      insert into public.website_content (org_id, section, key, title, subtitle, cta_label, cta_link, bg_color, display_order, is_active)
      values
        (v_org, 'promo_grid_1', 'perfect_frames', 'Find Your Perfect Frames', 'Latest styles for every personality.', 'Shop Now', '/eyeglasses', 'from-amber-50 via-yellow-50 to-orange-50', 1, true),
        (v_org, 'promo_grid_1', 'sunglasses_move', 'Sunglasses That Move With You', 'Style. Protection. Everyday.', 'Shop Now', '/sunglasses', 'from-slate-900 via-navy-900 to-slate-800', 2, true);
    end if;

    if not exists (select 1 from public.website_content where org_id = v_org and section = 'promo_grid_2') then
      insert into public.website_content (org_id, section, key, title, subtitle, cta_label, cta_link, bg_color, display_order, is_active)
      values
        (v_org, 'promo_grid_2', 'blue_light_defense', 'Blue Light Defense For Modern Life', 'Work. Study. Screen. See Better.', 'Shop Now', '/computer-glasses', 'from-stone-100 via-amber-50/70 to-stone-50', 1, true),
        (v_org, 'promo_grid_2', 'make_moment_yours', 'Make The Moment Yours', 'Designer frames for every mood.', 'Shop Now', '/eyeglasses', 'from-emerald-950 via-teal-900 to-slate-900', 2, true);
    end if;

    if not exists (select 1 from public.website_content where org_id = v_org and section = 'trust_bar') then
      insert into public.website_content (org_id, section, key, title, icon, cta_link, display_order, is_active)
      values
        (v_org, 'trust_bar', 'free_eye_testing', 'Free Eye Testing', 'eye', '/eye-test', 1, true),
        (v_org, 'trust_bar', 'fast_delivery', 'Fast Spectacle Delivery', 'clock', '/shipping', 2, true),
        (v_org, 'trust_bar', 'same_day_repairs', 'Same-Day Repairs', 'wrench', '/repair', 3, true),
        (v_org, 'trust_bar', 'genuine_brands', 'Genuine Lenses & Brands', 'shield', '/quality-check', 4, true);
    end if;

    if not exists (select 1 from public.website_content where org_id = v_org and section = 'kids_banner') then
      insert into public.website_content (org_id, section, key, title, subtitle, badge, cta_label, cta_link, bg_color, display_order, is_active)
      values
        (v_org, 'kids_banner', 'main', 'Kids Eyewear Built For Brighter Tomorrows', 'Safe. Stylish. Durable.', 'Happy Eyes, Brighter Days', 'Shop Now', '/kids', 'from-sky-100 via-sky-50 to-amber-50', 1, true);
    end if;

    if not exists (select 1 from public.website_content where org_id = v_org and section = 'promo_grid_3') then
      insert into public.website_content (org_id, section, key, title, subtitle, cta_label, cta_link, bg_color, display_order, is_active)
      values
        (v_org, 'promo_grid_3', 'stylish_frames', 'Stylish Frames For Every You', 'Classic. Trendy. Timeless.', 'Shop Now', '/eyeglasses', 'from-rose-50 via-pink-50 to-amber-50', 1, true),
        (v_org, 'promo_grid_3', 'computer_glasses', 'Computer Glasses Work Smarter See Clearer', 'Reduce digital strain with blue light lenses.', 'Shop Now', '/computer-glasses', 'from-indigo-100 via-violet-50 to-sky-50', 2, true);
    end if;

    if not exists (select 1 from public.website_content where org_id = v_org and section = 'brand_showcase') then
      insert into public.website_content (org_id, section, key, title, subtitle, cta_label, cta_link, display_order, is_active)
      values
        (v_org, 'brand_showcase', 'ray_ban', 'Ray-Ban', null, 'Shop Ray-Ban', '/shop?brand=Ray-Ban', 1, true),
        (v_org, 'brand_showcase', 'oakley', 'OAKLEY', null, 'Shop Oakley', '/shop?brand=Oakley', 2, true),
        (v_org, 'brand_showcase', 'fastrack', 'fastrack', null, 'Shop Fastrack', '/shop?brand=Fastrack', 3, true),
        (v_org, 'brand_showcase', 'essilor', 'essilor', null, 'Shop Essilor', '/lenses', 4, true),
        (v_org, 'brand_showcase', 'titan_eye', 'TITAN EYE+', null, 'Shop Titan', '/shop?brand=Titan', 5, true),
        (v_org, 'brand_showcase', 'lenskart', 'lenskart', null, 'Shop Lenskart', '/shop?brand=Lenskart', 6, true),
        (v_org, 'brand_showcase', 'vincent_chase', 'VINCENT CHASE', null, 'Shop Vincent Chase', '/shop?brand=Vincent%20Chase', 7, true);
    end if;
  end loop;
end $$;

-- 2. Allow push_outbox to target all active subscribers in an org (staff or customers)
--    via an admin-callable RPC so ERP Website Studio / Settings can send announcements & test pushes.
create or replace function public.enqueue_org_push_broadcast(
  p_title text,
  p_body text,
  p_url text default '/',
  p_audience text default 'all' -- 'all' | 'staff' | 'customers'
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := public.current_org();
  v_count int := 0;
begin
  if v_org is null or not public.is_admin() then
    raise exception 'Only organization admins can send broadcast push notifications';
  end if;

  insert into public.push_outbox (org_id, user_id, title, body, url)
  select distinct
    ps.org_id,
    ps.user_id,
    left(coalesce(nullif(trim(p_title), ''), 'Power Eyes Opticals'), 120),
    left(coalesce(trim(p_body), ''), 240),
    case when p_url like '/%' then p_url else '/' end
  from public.push_subscriptions ps
  where ps.org_id = v_org
    and ps.invalidated_at is null
    and ps.user_id is not null
    and (
      p_audience = 'all'
      or (p_audience = 'staff' and exists (
        select 1 from public.profiles pr where pr.id = ps.user_id and pr.org_id = v_org and pr.is_approved = true
      ))
      or (p_audience = 'customers' and (
        ps.customer_id is not null
        or not exists (
          select 1 from public.profiles pr where pr.id = ps.user_id and pr.org_id = v_org and pr.is_approved = true
        )
      ))
    );

  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.enqueue_org_push_broadcast(text, text, text, text) from public, anon;
grant execute on function public.enqueue_org_push_broadcast(text, text, text, text) to authenticated;
