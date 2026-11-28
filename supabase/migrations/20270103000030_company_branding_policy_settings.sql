-- Company, branding and policy settings: catalogue aliases and tenant defaults
-- from packages/settings/src/defaults.ts. Existing org_settings values are
-- authoritative; the canonical default row is inserted only when neither the
-- canonical key nor its legacy key is already present for that organisation.

insert into public.setting_definitions (
  key, legacy_key, module, section, label, scope, value_type, default_value,
  is_public, is_secret, write_role, requires_approval, sort_order
) values
  ('company.documents', 'company_documents', 'company', 'business', 'Company documents', 'org', 'json',
   '[]'::jsonb, true, false, 'admin', false, 530),
  ('branding.logo_url', 'brand_logo_url', 'branding', 'branding', 'Logo URL', 'org', 'string',
   '""'::jsonb, true, false, 'admin', false, 540),
  ('branding.primary', 'brand_primary', 'branding', 'branding', 'Primary brand colour', 'org', 'string',
   '"#0A2240"'::jsonb, true, false, 'admin', false, 550),
  ('branding.accent', 'brand_accent', 'branding', 'branding', 'Accent brand colour', 'org', 'string',
   '"#C48A3F"'::jsonb, true, false, 'admin', false, 560),
  ('company.policy_returns', 'policy_returns', 'company', 'policies', 'Returns policy', 'org', 'string',
   '""'::jsonb, true, false, 'admin', false, 570),
  ('company.policy_warranty', 'policy_warranty', 'company', 'policies', 'Warranty policy', 'org', 'string',
   '""'::jsonb, true, false, 'admin', false, 580),
  ('company.policy_privacy', 'policy_privacy', 'company', 'policies', 'Privacy policy', 'org', 'string',
   '""'::jsonb, true, false, 'admin', false, 590)
on conflict (key) do update set
  legacy_key = excluded.legacy_key,
  module = excluded.module,
  section = excluded.section,
  label = excluded.label,
  scope = excluded.scope,
  value_type = excluded.value_type,
  default_value = excluded.default_value,
  is_public = excluded.is_public,
  is_secret = excluded.is_secret,
  write_role = excluded.write_role,
  requires_approval = excluded.requires_approval,
  sort_order = excluded.sort_order,
  updated_at = now();

insert into public.org_settings (org_id, key, value)
select o.id, d.key, d.value
  from public.organizations o
 cross join (values
   ('company.documents'::text, 'company_documents'::text, '[]'::jsonb),
   ('branding.logo_url'::text, 'brand_logo_url'::text, '""'::jsonb),
   ('branding.primary'::text, 'brand_primary'::text, '"#0A2240"'::jsonb),
   ('branding.accent'::text, 'brand_accent'::text, '"#C48A3F"'::jsonb),
   ('company.policy_returns'::text, 'policy_returns'::text, '""'::jsonb),
   ('company.policy_warranty'::text, 'policy_warranty'::text, '""'::jsonb),
   ('company.policy_privacy'::text, 'policy_privacy'::text, '""'::jsonb)
 ) as d(key, legacy_key, value)
 where not exists (
   select 1 from public.org_settings s
    where s.org_id = o.id
      and s.key in (d.key, d.legacy_key)
 )
on conflict (org_id, key) do nothing;
