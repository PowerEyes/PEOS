-- Logo / address / e-mail saved in ERP → Company are shown on the public website
-- and the customer-portal prescription print.
create or replace view public.public_site_settings as
  select key, value from public.org_settings
  where org_id = public.request_org()
    and key in ('whatsapp_number', 'instagram', 'analytics_id',
                'brand_logo_url', 'business_address', 'business_email');
grant select on public.public_site_settings to anon, authenticated;
