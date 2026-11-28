# Migrations, consolidated by module

12 files replace the 112 individual migrations. SQL is verbatim: every source file is copied whole, under a `-- >>> <source file>` marker, and nothing was edited or removed. Each module's header lists its sources.

Apply in filename order (`01_` … `12_`).

| # | Module | Contents |
|---|--------|----------|
| 01 | core_erp | organisations, branches, profiles, customers, prescriptions, inventory, sales, lab, GST, repairs, appointments |
| 02 | website_commerce | storefront catalogue, cart/checkout, purchase invoices, lens recommendation, coupons |
| 03 | clinical_crm_portal | eye exams, loyalty, CRM, family, customer self-service/documents, sale↔Rx lifecycle |
| 04 | catalog_cms_settings | conversion features, CMS images, catalog views, settings system, branch media, purchase stock posting |
| 05 | sales_integrity | `place_sale` idempotency chain, lens images, schema hardening |
| 06 | finance_purchasing_cms | cashbook, purchase orders, suppliers, lenses guide CMS, document links, security hardening |
| 07 | tenancy_rbac | tenancy, roles, permissions, branch access, portal lockdown, site pages, clinical website, workflows, offline sync |
| 08 | settings_saas_billing | settings configuration, Rx approval, subscription engine, platform alignment, enforcement, checkout, lifecycle |
| 09 | fixes_hardening | phone uniqueness, cross-tenant fixes, role model, break-glass, grandfather backfill, drift repair, audit fixes |
| 10 | payroll_backup_grants | payroll, bank, attendance, leave, grants hardening, qty/credit-note caps, loyalty guards, error log |
| 11 | website_leads_final | clinical services, page fixes, SaaS leads, placeholder links, owner invitation, final grants, storefront/sale fixes |
| 12 | settings_control_plane | settings definitions/effective settings/hardening (see known issue) |

Ordering notes (file order only, no SQL changed): `20261127010000_guide_accessories` runs after `site_pages_defaults` (it needs `site_pages.is_system`); `20261127000000_platform_live_alignment` runs after `subscription_engine` (it needs `platform_users`); `20270104000000_service_role_context_fix` runs in module 12 (it needs the settings control plane).

## Known issue in the source SQL (not changed)
`20261229000000_settings_control_plane.sql` (module 12) fails with `cannot cast type text[] to jsonb`: it uses `array['a','b']::jsonb` in the seed `insert` (lines ~84 and ~125 of that file). `to_jsonb(array['a','b'])` is the valid form. Until that is corrected, module 12 cannot apply; modules 01–11 apply cleanly.

## Other folders
- `../platform/` — the standalone SaaS-platform schema (own `organizations` table; conflicts with the ERP schema, apply only to a separate database).
- `../disabled_not_applied/` — retired migrations, kept for reference.
- The older generated baseline files (`01_foundation_core` … `09_hardening_fixes`) and `REMOVED.json` were duplicates of the originals (and omitted superseded functions), so they are not included.
