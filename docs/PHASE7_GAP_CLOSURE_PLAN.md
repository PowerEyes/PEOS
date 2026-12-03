# PowerOS Phase 7 gap-closure plan and working evidence record

**Status:** `PARTIALLY VERIFIED — NOT GA`  
**Baseline:** HEAD `d7abb25b` (`origin/main` also `d7abb25b`); verification captured on 2026-12-01, with staging migration application captured on 2026-12-02, against the dirty working tree.  
**Source of truth:** `docs/PowerOS_Master_PRD_v1.0_2026-11-16.md`, especially §14.2, §14.3, §16, §18 and §19.

> This is a working evidence record for implementation and local verification. It is **not** a claim that production deployment has occurred, runtime/RLS/E2E tests have passed, external reviews have completed, or the product is GA. Migrations `20270301000100`–`20270301000600` were applied atomically to the configured test/staging Supabase database on 2026-12-02; production/live application and rollback remain unproven.

## 1. Interpretation and rules

- **Assumption:** the “seven build pillars” are read as PRD §19 gates **G1–G7**; G8 is tracked separately in `docs/G7_G8_CERTIFICATION_TEMPLATE.md`.
- Every milestone must attach requirement IDs, a file/schema owner, a passing command log, a denied-identity log, and an evidence artifact before its status can change.
- File paths below are ownership targets derived from the PRD and current monorepo layout; verify the concrete path against the branch being audited.
- Do not mark a milestone complete from generated code alone. External clinical, tax/accounting, security, legal and founder approvals remain `PENDING / NOT SIGNED`.

## 2. Milestone-to-pillar ownership

| Milestone | Build pillar / gate | Scope and requirement traceability | File / schema ownership | Verification commands (attach actual output) | Implementation status | Verification status |
|---|---|---|---|---|---|---|
| **M1** | P1 Foundation & isolation (G1) | `PLAT-001`–`PLAT-010`, `AUTH-001`–`AUTH-007`, `SEC-001`–`SEC-010`, `NFR-006`, `NFR-008`, `NFR-012` | `apps/erp/`, `apps/web/`, `apps/saas-platform/`, `apps/saas-website/`, `packages/settings/`, `supabase/migrations/`; platform/identity/audit tables per PRD §14.2; `docs/SECURITY_THREAT_MODEL.md`, `docs/PERMISSIONS_MATRIX.md` | `pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm verify:migrations`, `pnpm test:db`, `pnpm test:e2e`, `pnpm audit:links` | `IMPLEMENTED IN WORKING TREE` | `PARTIAL — typecheck/build/unit/links pass; migration apply, RLS/denied-identity probes and E2E pending` |
| **M2** | P2 SaaS control plane (G2) | `PLAT-011`–`PLAT-020`, `AUTH-010`, `NFR-001`, `NFR-003`, `NFR-008`, `NFR-013` | `apps/saas-platform/`, `apps/saas-website/`, `services/email/`; organizations, domains, subscriptions, entitlements, usage meters, subscription invoices, support grants per §14.2 | `pnpm typecheck`, `pnpm test:unit`, `pnpm test:e2e`, `pnpm lifecycle:sweep`; subscription lifecycle + signed-webhook replay fixture | `IMPLEMENTED IN WORKING TREE` | `PARTIAL — typecheck/build/unit pass; invitation acceptance, signed-webhook replay and lifecycle sweep not proven; Razorpay webhook secret unset` |
| **M3** | P3 CRM & clinical (G3) | `CRM-001`–`CRM-012`, `CLN-001`–`CLN-030`, `AUTH-008`, `AUTH-009`, `SEC-004`, `NFR-007`, `NFR-014`; UAT-03–07, UAT-16–17, UAT-26 | `apps/erp/src/app/(app)/customers/`, `appointments/`, `examination-form.tsx`, `prescriptions/`; `packages/business-rules/src/rx-ocr.ts`; customer/family/clinic/prescription/Rx-version tables and private storage paths; `docs/CLINICAL_VALIDATION_PACK_TEMPLATE.md` | `pnpm test:unit`, `pnpm test:e2e:erp`, `pnpm test:db`; optometrist-led clinical pack `PENDING / NOT SIGNED` | `IMPLEMENTED IN WORKING TREE` | `PARTIAL — typecheck/build/unit pass; migrations applied to test/staging DB; clinical DB/E2E and optometrist sign-off PENDING / NOT SIGNED` |
| **M4** | P4 Catalogue, LPIMS, stock & display (G4) | `CAT-001`–`CAT-012`, `INV-001`–`INV-011`, `DISP-001`–`DISP-010`, `NFR-004`; UAT-08–10 | `apps/erp/src/app/(app)/inventory/`, `products/`, `dispensing/`, `stock-*`, `transfers/`, `displays/`; product/variant, price matrix, stock movement, reservation, display slot and GRN tables | `pnpm test:unit`, `pnpm test:e2e:erp`, `pnpm test:db`; conservation + concurrent reservation replay suite | `IMPLEMENTED IN WORKING TREE` | `PARTIAL — typecheck/build/unit pass; migrations applied to test/staging DB; conservation and concurrent-reservation DB suites pending` |
| **M5** | P5 Sales, lab, repairs & finance (G5) | `SALE-001`–`SALE-013`, `ORDER-001`–`ORDER-014`, `LAB-001`–`LAB-011`, `REPAIR-001`–`REPAIR-009`, `FIN-001`–`FIN-015`, `PEOPLE-001`–`PEOPLE-009`; UAT-11–15, UAT-18, UAT-25 | `apps/erp/src/app/(app)/sales/`, `pos.tsx`, `orders/`, `workshop/`, `repairs/`, `finance/`, `payroll/`; `apps/web/src/app/api/checkout/`; order/payment/invoice/credit-note/journal/payroll tables and webhook events; `docs/TAX_FINANCE_FIXTURE_PACK_TEMPLATE.md` | `pnpm test:unit`, `pnpm test:e2e`, `pnpm test:db`; webhook replay + ledger reconciliation suite; accountant sign-off `PENDING / NOT SIGNED` | `IMPLEMENTED IN WORKING TREE` | `PARTIAL — typecheck/build/unit pass; migrations applied to test/staging DB; webhook replay and ledger reconciliation pending; accountant sign-off PENDING / NOT SIGNED` |
| **M6** | P6 Storefront, embedded Vision ID & CMS (G6) | `WEB-001`–`WEB-017`, `PORT-001`–`PORT-010`, `CMS-01`–`CMS-21`, `NFR-009`, `NFR-010`; UAT-15–17 | `apps/web/src/app/`, `apps/erp/src/app/(app)/website/`, `settings/`; website theme/page/version/CMS/media tables; published projections and signed document URLs | `pnpm typecheck`, `pnpm test:e2e:web`, `pnpm audit:links`; cross-tenant storefront and `/account/*` denial probes | `IMPLEMENTED IN WORKING TREE` | `PARTIAL — typecheck/build/unit/links pass; lens price gating code-reviewed; unauthenticated `/account/*` denial passes; browser checkout and authenticated account-flow E2E pending` |
| **M7** | P7 Engagement, offline, print & observability (G7) | `COMMS-001`–`COMMS-010`, `REPORT-001`–`REPORT-009`, `OFF-001`–`OFF-010`, `DOC-13`–`DOC-17`, `NFR-005`, `NFR-007`, `NFR-011`, `NFR-015`–`NFR-018`; UAT-19, UAT-22–24, UAT-27–28 | `services/email/`, `apps/web/src/lib/`, `apps/erp/src/app/(app)/communications/`, `reports/`, `offline-sync/`; communications, queue, push, audit, backup/export and print artifacts; `docs/PRINT_DEVICE_CERTIFICATION_TEMPLATE.md`, `docs/UAT_EVIDENCE_INDEX.md` | `pnpm test:unit`, `pnpm test:e2e`, `pnpm test:db`, `pnpm lifecycle:sweep`; real device/PDF/provider/restore evidence `PENDING` | `IMPLEMENTED IN WORKING TREE` | `PARTIAL — typecheck/build/unit pass; migrations applied to test/staging DB; provider/email, real device/PDF and restore evidence pending` |

## 2a. Verification captured on 2026-12-01

| Check | Result | Notes |
|---|---|---|
| `pnpm --filter @poweros/erp typecheck` | PASS | Exit code 0; re-run after the final `/displays` scan-branch action change. |
| `pnpm --filter web typecheck` | PASS | Exit code 0. |
| `pnpm --filter @poweros/saas-website typecheck` | PASS | Exit code 0. |
| `pnpm --filter poweros-saas-platform typecheck` | PASS | Exit code 0. |
| `pnpm --filter @poweros/erp build` | PASS | Next.js production build completed after the final action change; warnings only (`<img>`, hook dependencies). |
| `pnpm --filter web build` | PASS | Next.js production build completed; warnings only (`<img>`). `/account/settings` and `/my/settings` routes exist. |
| `pnpm --filter @poweros/saas-website build` | PASS | 50 static pages generated; edge-runtime static-generation warning only. |
| `pnpm --filter poweros-saas-platform build` | PASS | 18 static pages generated. |
| `pnpm test:unit` | PASS | 76 tests passed, 0 failed; re-run after the final changes. Warnings are `MODULE_TYPELESS_PACKAGE_JSON` only. |
| `pnpm audit:links` | PASS | Exit code 0. |
| `pnpm verify:migrations` | BLOCKED | Pre-existing duplicate version timestamps (18 total; first is `20261127000000`, shared by `fix_rbac_function_signatures.sql` and `platform_live_alignment.sql`). The Phase 7 `2027030100*` versions are unique. |
| `pnpm test:db` | NOT RUN | Migrations are now applied to the configured test/staging database, but the DB/RLS suite has not been executed. |
| `pnpm test:e2e`, `pnpm test:e2e:erp`, `pnpm test:e2e:web` | NOT RUN | Authenticated browser/E2E environment variables are unset. |
| `pnpm lifecycle:sweep` | NOT RUN | Requires lifecycle scheduler credentials/environment. |
| `GET http://localhost:3000/api/health` | PASS | HTTP 200; database check `ok`. Local production web server only. |
| Lens wizard price gating | STATIC REVIEW PASS | Frame price is gated on explicit frame confirmation; lens total is gated on explicit package selection; package base prices are hidden until selected. Browser interaction was not verified because no desktop browser is connected and the live demo frames have `power_eligible=false`. |
| `/account/*` rewrite behaviour | PASS (unauthenticated denial) | `/account`, `/account/settings`, `/account/orders` and `/my/settings` all return `307 -> /login` without a session. `/account/settings` and `/my/settings` are present in the production route list. Authenticated account-flow E2E remains pending. |

## 2b. Static migration hardening from the final review

These are SQL/action changes made during static review of migrations `20270301000100`–`20270301000600`. They were applied to the configured test/staging database on 2026-12-02; they remain **not applied to production/live Supabase**.

| Area | Hardening added | Evidence |
|---|---|---|
| Display stock conservation (`20270301000300`) | Zero-delta movement between two distinct locations now transfers one on-hand unit between the source and destination balances instead of leaving the unit in the backroom. `display_place()` locks the variant/branch balances before checking and placing, so two slots cannot consume the same unplaced unit. | Static review of `variant_move()` / `display_place()`; ERP typecheck and production build pass. DB concurrency test remains pending. |
| Stock-move authorization (`20270301000300`) | The caller-controlled `internal` / `stock_movement:%` bypass was removed from the public `variant_move()` RPC. The public wrapper now enforces tenant, `stock_adjust` permission and branch scope, forces the tenant/actor from the session, and delegates to `variant_move_internal()` whose execute privilege is revoked from `anon`/`authenticated`. Triggers call the internal primitive directly. | Static review; `variant_move()` remains the only client-granted path. Applied to test/staging; DB permission test still pending. |
| Display scan scope (`20270301000300` + ERP action) | `display_scan()` accepts an optional branch, validates branch access, scopes slot/placement lookup to it, and records unknown scans against an explicit branch. The `/displays` action now passes the selected branch. | ERP typecheck and production build pass; applied to test/staging; live scan test still pending. |
| Clinical Rx fabrication (`20270301000400`) | Insert triggers now reject directly inserted `verified` spectacle/contact-lens rows. Verification always records the authenticated clinician as `verified_by`; caller-supplied verifier ids are overwritten. Eye rows must belong to the same organisation as their parent prescription. | Static review of `spv_guard_immutable()`, `clp_guard_verify()`, and eye parent guards. Clinical acceptance remains `PENDING / NOT SIGNED`. |
| Grant coverage (`20270301000400`) | The new clinical tables retain explicit `revoke`/`grant` statements for authenticated and service roles. | Static review; applied to test/staging; DB grant test still pending. |
| Journal integrity (`20270301000500`) | Draft-journal cascade deletion is allowed even when the parent row is removed first. Moving journal lines out of a posted journal is blocked, and journal lines are checked against the journal organisation. | Static review of `journal_lines_guard()`. Ledger reconciliation remains pending. |
| Offline/push (`20270301000600`) | Offline rows receive a per-tenant `offline_id`; unfinished legacy states fold into the reconciliation queue; clients can only update queue status/conflict notes, not server ids or resolution fields. Push endpoints remain tenant-scoped and transport keys never render. | Static review. Real device/PWA, push-provider and restore evidence remain pending. |

## 2c. Test/staging migration application (2026-12-02)

| Item | Result |
|---|---|
| Target | Database configured by `.env` (`DATABASE_URL` / `SUPABASE_DB_URL`), PostgreSQL 17.11. `ENVIRONMENT_SAFETY_REPORT.md` labels this a local development staging/test project. |
| Pre-flight | The final pre-flight executed all seven SQL files inside `BEGIN … ROLLBACK`. Earlier dry-runs exposed a syntax error in the `20270301000300` variant index expression, fixed by adding the required outer parentheses, and the missing `offline_transactions` dependency. |
| Prerequisite | `public.offline_transactions` was absent. `20261128110000_offline_sync_queue.sql` was applied as the one required prerequisite for `20270301000600`. |
| Applied atomically | `20261128110000`, then `20270301000100`–`20270301000600`, in one transaction with an advisory lock. Migration history moved from 94 to 101 rows. |
| Post-apply verification | Migration rows present; key tables and RLS enabled; `display_scan(text,text,uuid)` present; `variant_move()` granted to `authenticated`; `variant_move_internal()` not granted to `anon`/`authenticated`. |
| Still not done | Remaining pending migrations, `pnpm test:db`, RLS/negative-identity probes, stock/ledger concurrency tests, production application and rollback. |

> Note: 16 additional migration files (`20270107000000`–`20270112000000`) appeared in the working tree while this task was running. They were not part of the approved apply set and were left untouched and unapplied.

## 3. Evidence gate per milestone

| Gate item | Required artifact | Current status |
|---|---|---|
| Requirement mapping | Issue/story IDs linked to PRD IDs and original source row | `PARTIAL — milestone mapping present; per-row traceability approval pending` |
| Design / API / schema contract | Versioned contract, migration + rollback, privacy and threat notes | `PARTIAL — migrations applied to test/staging; production apply and rollback not exercised` |
| Positive and negative tests | Unit, integration, RLS/storage and Playwright logs with identities used | `PARTIAL — 76/76 unit tests pass; DB/RLS/E2E pending` |
| Device / document evidence | Real printer, scanner, PDF and mobile/tablet/desktop artifacts where relevant | `PENDING — real artifacts not produced` |
| Specialist acceptance | Optometrist / accountant / legal / security acceptance as applicable | `PENDING / NOT SIGNED` |
| Founder acceptance | Staging demonstration and traceability-row approval | `PENDING / NOT SIGNED` |

## 4. Open dependencies

| ID | Dependency | Owner | Status |
|---|---|---|---|
| D01–D05 | Clinical parameter and content decisions | Qualified optometrist | `IN PROGRESS / PENDING VERIFICATION` |
| D06–D09 | GST, entity, merchant-of-record and policy decisions | Founder / CA / legal | `IN PROGRESS / PENDING VERIFICATION` |
| D10–D11 | Language-at-GA and offline policy | Founder / operations / security | `IN PROGRESS / PENDING VERIFICATION` |
| SEC-010 | Independent penetration test and security acceptance | Security lead / external tester | `IN PROGRESS / PENDING VERIFICATION` |
| NFR-005 | Tested tenant-aware backup restore | Engineering + founder | `IN PROGRESS / PENDING VERIFICATION` |

## 5. Remaining blockers to GA

- Phase 7 migrations are applied to the configured test/staging database; production application and rollback are unproven.
- `pnpm verify:migrations` is blocked by pre-existing duplicate timestamps (18 total; first is `20261127000000`).
- DB, RLS, denied-identity and authenticated E2E suites have not run in this environment.
- Razorpay webhook secret is unset; production email transport, OCR host/model weights and authenticated E2E credentials remain unresolved.
- G7/G8, optometrist, accountant, legal, security/pentest, device-certification and founder sign-offs remain `PENDING / NOT SIGNED`.
- No GA release claim is made by this document.
