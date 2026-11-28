-- Storefront phase 4 settings: catalogue metadata and tenant defaults from
-- apps/web/src/lib/storefront-config.ts and packages/settings/src/defaults.ts.
-- Defaults are inserted for existing organisations only when the canonical row
-- is absent, so live edits are never overwritten. All values are non-secret
-- and are exposed only through public_storefront_settings.

insert into public.setting_definitions (
  key, module, section, label, scope, value_type, default_value,
  is_public, is_secret, write_role, affects_transactions, snapshot_policy, sort_order
) values
  ('storefront.delivery_fee', 'storefront', 'checkout', 'Delivery fee', 'org', 'number',
   '99'::jsonb, true, false, 'admin', true, 'order', 450),
  ('storefront.free_shipping_threshold', 'storefront', 'checkout', 'Free shipping threshold', 'org', 'number',
   '999'::jsonb, true, false, 'admin', true, 'order', 460),
  ('storefront.theme_accent', 'storefront', 'branding', 'Theme accent colour', 'org', 'string',
   '"#C48A3F"'::jsonb, true, false, 'admin', false, 'none', 470),
  ('storefront.currency', 'storefront', 'checkout', 'Storefront currency', 'org', 'string',
   '"INR"'::jsonb, true, false, 'admin', true, 'order', 480),
  ('storefront.referral_points', 'storefront', 'loyalty', 'Referral points', 'org', 'number',
   '200'::jsonb, true, false, 'admin', false, 'none', 490),
  ('storefront.referral_discount', 'storefront', 'loyalty', 'Referral discount', 'org', 'number',
   '100'::jsonb, true, false, 'admin', true, 'order', 500),
  ('storefront.review_min_length', 'storefront', 'reviews', 'Minimum review length', 'org', 'number',
   '10'::jsonb, true, false, 'admin', false, 'none', 510),
  ('storefront.states', 'storefront', 'checkout', 'Delivery states', 'org', 'json',
   '["Tamil Nadu","Andhra Pradesh","Karnataka","Kerala","Maharashtra","Delhi","Gujarat","Rajasthan","West Bengal","Other"]'::jsonb,
   true, false, 'admin', false, 'none', 520)
on conflict (key) do update set
  module = excluded.module,
  section = excluded.section,
  label = excluded.label,
  scope = excluded.scope,
  value_type = excluded.value_type,
  default_value = excluded.default_value,
  is_public = excluded.is_public,
  is_secret = excluded.is_secret,
  write_role = excluded.write_role,
  affects_transactions = excluded.affects_transactions,
  snapshot_policy = excluded.snapshot_policy,
  sort_order = excluded.sort_order,
  updated_at = now();

insert into public.org_settings (org_id, key, value)
select o.id, v.key, v.value
  from public.organizations o
 cross join (values
   ('storefront.delivery_fee'::text, '99'::jsonb),
   ('storefront.free_shipping_threshold'::text, '999'::jsonb),
   ('storefront.theme_accent'::text, '"#C48A3F"'::jsonb),
   ('storefront.currency'::text, '"INR"'::jsonb),
   ('storefront.referral_points'::text, '200'::jsonb),
   ('storefront.referral_discount'::text, '100'::jsonb),
   ('storefront.review_min_length'::text, '10'::jsonb),
   ('storefront.states'::text,
    '["Tamil Nadu","Andhra Pradesh","Karnataka","Kerala","Maharashtra","Delhi","Gujarat","Rajasthan","West Bengal","Other"]'::jsonb)
 ) as v(key, value)
 where not exists (
   select 1 from public.org_settings s
    where s.org_id = o.id and s.key = v.key
 )
on conflict (org_id, key) do nothing;

-- Platform-wide feature switches consumed by apps/web/src/lib/platform-flags.ts.
-- Missing rows mean enabled; these explicit defaults preserve that behaviour.
insert into public.platform_settings (key, value)
values
  ('demo_enabled', 'false'::jsonb),
  ('signup_enabled', 'true'::jsonb)
on conflict (key) do nothing;
