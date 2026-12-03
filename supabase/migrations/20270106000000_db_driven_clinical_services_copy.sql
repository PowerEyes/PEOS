-- Public /clinical-services copy was hardcoded in the storefront route. Seed an
-- ERP-editable site_pages record so the eyebrow, intro, empty state, breadcrumb,
-- link labels and booking CTA can be changed in Website > Pages & Guides.
-- Service cards themselves continue to come from public.clinical_services.

insert into public.site_pages (org_id, slug, kind, title, subtitle, body, show_in_nav, display_order)
select o.id,
       'clinical-services',
       'page',
       'Clinical Services',
       'Eye examinations, assessments and follow-up care',
       $cfg${
         "eyebrow": "Clinical Care",
         "intro": "Explore our eye examinations, assessments and follow-up services. Book an appointment to discuss the service that best fits your needs.",
         "homeLabel": "Clinical Care",
         "storeLinkLabel": "Optical Store",
         "exploreLabel": "Explore",
         "empty": "No clinical services are currently available. Please contact our clinic.",
         "booking": {
           "title": "Ready to book?",
           "text": "Choose your preferred appointment and branch.",
           "label": "Book an examination",
           "href": "/eye-test/booking"
         }
       }$cfg$::jsonb,
       false,
       6
from public.organizations o
where not exists (
  select 1 from public.site_pages p
  where p.org_id = o.id and p.slug = 'clinical-services'
);

-- New organisations must get the same editable page from the first insert.
create or replace function public.trg_org_seed_clinical_services_page()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  insert into public.site_pages (org_id, slug, kind, title, subtitle, body, show_in_nav, display_order)
  values (
    new.id,
    'clinical-services',
    'page',
    'Clinical Services',
    'Eye examinations, assessments and follow-up care',
    $cfg${
      "eyebrow": "Clinical Care",
      "intro": "Explore our eye examinations, assessments and follow-up services. Book an appointment to discuss the service that best fits your needs.",
      "homeLabel": "Clinical Care",
      "storeLinkLabel": "Optical Store",
      "exploreLabel": "Explore",
      "empty": "No clinical services are currently available. Please contact our clinic.",
      "booking": {
        "title": "Ready to book?",
        "text": "Choose your preferred appointment and branch.",
        "label": "Book an examination",
        "href": "/eye-test/booking"
      }
    }$cfg$::jsonb,
    false,
    6
  )
  on conflict (org_id, slug) do nothing;
  return new;
end;
$fn$;

drop trigger if exists trg_org_seed_clinical_services_page on public.organizations;
create trigger trg_org_seed_clinical_services_page
after insert on public.organizations
for each row execute function public.trg_org_seed_clinical_services_page();

-- Structure page: hide it rather than deleting it.
update public.site_pages
set is_system = true
where slug = 'clinical-services';

revoke execute on function public.trg_org_seed_clinical_services_page() from public, anon, authenticated;
