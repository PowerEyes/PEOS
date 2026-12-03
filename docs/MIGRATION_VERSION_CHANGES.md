# Migration version changes (for databases that already applied the old names)

Duplicate version numbers broke `supabase db push`, and two files ran before the tables they need. Each file below was given a unique version; SQL inside is unchanged unless listed under 'Edited'. On a database that already ran the old version, mark the new version as applied instead of re-running it:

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

Then: `supabase migration repair --status applied <new version>` and `--status reverted <old version>`.

## Edited (never applied successfully before)
- 20261229000001_settings_control_plane.sql: `array[...]::jsonb` -> `to_jsonb(array[...])`; `m.label` -> `initcap(m.key)`.

## New
- 20270106000000 payslip_zero_pay_pt, 20270106000100 prescription_guard_clinical_edit, 20270106000200 backfill_skip_corrected_rx, 20270106000300 provision_self_serve_org, 20270106000400 provision_org_for_owner.
