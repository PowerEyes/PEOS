# Migration version changes

Duplicate version numbers broke `supabase db push`, and several migrations were copied under a second version while being edited. The checked-in stream now has one canonical file per logical migration. Superseded copies are kept for audit in `supabase/migrations-archive/` and are **not** read by the Supabase CLI or `scripts/run-staging-migrations.mjs`.

`pnpm verify:migrations` validates the canonical stream (172 unique versions at the 2026-12-03 staging freeze).

## 2026-12-03 staging freeze reconciliation

### Renumbered because two distinct migrations shared a version

| Old file | Canonical file | Reason |
|---|---|---|
| `20270103000000_phase3_module_enforcement.sql` | `20270103000100_phase3_module_enforcement.sql` | `20270103000000_place_sale_service_org.sql` is the required release migration for this version. |
| `20270106000000_db_driven_clinical_services_copy.sql` | `20270106000500_db_driven_clinical_services_copy.sql` | `20270106000000_payslip_zero_pay_pt.sql` keeps the original version; the clinical copy migration was moved after the other 20270106 migrations. |

### Archived exact or superseded copies

The canonical file in the right-hand column is the one that remains in `supabase/migrations/`.

| Archived from `supabase/migrations/` | Canonical file kept |
|---|---|
| `20261125020000_site_pages.sql` | `20261125000000_site_pages.sql` |
| `20261126010000_product_costs.sql` | `20261126020000_product_costs.sql` |
| `20261126020000_branch_overview.sql` | `20261126030000_branch_overview.sql` |
| `20261127000000_ops_permissions.sql` | `20261127010000_ops_permissions.sql` |
| `20261127000000_platform_live_alignment.sql` | `20261201000100_platform_live_alignment.sql` |
| `20261127000001_platform_live_alignment.sql` | `20261201000100_platform_live_alignment.sql` |
| `20261127010000_guide_accessories.sql` | `20261219000100_guide_accessories.sql` |
| `20261127010001_guide_accessories.sql` | `20261219000100_guide_accessories.sql` |
| `20261223000000_sale_qty_cap.sql` | `20261223000001_sale_qty_cap.sql` |
| `20261224000000_leave_admin.sql` | `20261224000001_leave_admin.sql` |
| `20261224000001_credit_note_return_cap.sql` | `20261224000000_credit_note_return_cap.sql` |
| `20261225000000_payroll_rpc_grants.sql` | `20261225000001_payroll_rpc_grants.sql` |
| `20261225000001_loyalty_guards.sql` | `20261225000000_loyalty_guards.sql` |
| `20261226000000_payslip_override_revision.sql` | `20261226000001_payslip_override_revision.sql` |
| `20261226000001_error_logs.sql` | `20261226000000_error_logs.sql` |
| `20261227000000_website_pages_fix.sql` | `20261227000001_website_pages_fix.sql` |
| `20261227000001_clinical_services.sql` | `20261227000000_clinical_services.sql` |
| `20261228000000_website_restore_fix.sql` | `20261228000001_website_restore_fix.sql` |
| `20261228000001_saas_leads_public_plans.sql` | `20261228000000_saas_leads_public_plans.sql` |
| `20261229000000_settings_control_plane.sql` | `20261229000001_settings_control_plane.sql` |
| `20261229000001_clear_placeholder_links.sql` | `20261229000000_clear_placeholder_links.sql` |
| `20261230000000_settings_hardening.sql` | `20261230000001_settings_hardening.sql` |
| `20261230000001_owner_invitation.sql` | `20261230000000_owner_invitation.sql` |
| `20270102000001_place_sale_service_org.sql` | `20270103000000_place_sale_service_org.sql` |
| `20270102000002_place_sale_service_org.sql` | `20270103000000_place_sale_service_org.sql` |

### Old-name mappings for databases that already applied a renamed migration

For databases that already ran the old version, mark the canonical version as applied instead of re-running it:

```
old: 20261127000000_platform_live_alignment.sql  ->  new: 20261201000100_platform_live_alignment.sql
old: 20261127010000_guide_accessories.sql  ->  new: 20261219000100_guide_accessories.sql
old: 20261223000000_sale_qty_cap.sql  ->  new: 20261223000001_sale_qty_cap.sql
old: 20261224000000_leave_admin.sql  ->  new: 20261224000001_leave_admin.sql
old: 20261225000000_payroll_rpc_grants.sql  ->  new: 20261225000001_payroll_rpc_grants.sql
old: 20261226000000_payslip_override_revision.sql  ->  new: 20261226000001_payslip_override_revision.sql
old: 20261227000000_website_pages_fix.sql  ->  new: 20261227000001_website_pages_fix.sql
old: 20261228000000_website_restore_fix.sql  ->  new: 20261228000001_website_restore_fix.sql
old: 20261229000000_settings_control_plane.sql  ->  new: 20261229000001_settings_control_plane.sql
old: 20261230000000_settings_hardening.sql  ->  new: 20261230000001_settings_hardening.sql
```

Then run:

```
supabase migration repair --status applied <new version>
supabase migration repair --status reverted <old version>
```

Apply the same rule to the archived files above: if the database recorded the archived version, mark the canonical file's version as applied; do not replay the archived SQL.

## Edited (never applied successfully before)

- `20261229000001_settings_control_plane.sql`: `array[...]::jsonb` -> `to_jsonb(array[...])`; `m.label` -> `initcap(m.key)`.

## New

- `20270106000000` payslip_zero_pay_pt, `20270106000100` prescription_guard_clinical_edit, `20270106000200` backfill_skip_corrected_rx, `20270106000300` provision_self_serve_org, `20270106000400` provision_org_for_owner, `20270106000500` db_driven_clinical_services_copy.
