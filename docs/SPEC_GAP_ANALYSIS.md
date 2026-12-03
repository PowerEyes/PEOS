# PowerOS — gap list vs Master PRD v1.0 + ERP Module Spec v1.0
Method: static comparison of the repo (routes, migrations, tests) with the two specs. Nothing was run in a browser, so
"Present" means a matching route/table exists, not that it meets the spec's acceptance tests. Legend: ✅ present · 🟡 partial / verify · ❌ not found.
Priority: P0 launch blocker (spec §19.3) · P1 needed for GA · P2 later.

> Correction: migrations also contain display-shelf and repair-photo features (0020), so rows 19 and 24 are further along than first listed — verify against the spec.

## 1. ERP — 38 screens (ERP-01…38)
| # | Screen | Status | Gap to close | Pri |
|---|---|---|---|---|
| 01 Dashboard | ✅ owner/branch/employee dashboards | Verify KPI = report reconciliation, stale indicator, drill-downs | P1 |
| 02 Daily Tasks | ❌ no tasks route/table | Build tasks (assign, block-with-reason, evidence, dashboard alerts) | P1 |
| 03 Appointments | ✅ | Verify atomic slot lock (concurrent last slot), reschedule/holiday/buffer rules, reminders | P0 |
| 04 Customer 360 | ✅ customers/crm | Merge-review with reversible mapping, dedupe, import/export audit, Vision ID card print | P1 |
| 05 Eye Test | 🟡 consultations/optometrist | Versioned exam templates, finalize/sign, amendments not edits | P0 |
| 06 Prescription | ✅ + approval tests | **Contact-lens Rx (BC/DIA/fit) missing**; configurable expiry/ADD rules; compare versions; A5 PDF | P0 |
| 07 Lens Recommendation | 🟡 lpims | Explainable Good/Better/Best, exact-stock-first, override audit | P1 |
| 08 Measurements | ❌ no screen | OD/OS PD/heights/frame A-B-DBL, snapshots to lab job | P0 |
| 09 POS | ✅ sales/cashier | Hold/retrieve cart, F9, split-pay, discount approval limits, offline cash-only | P0 |
| 10 Orders | ✅ web-orders | Three separate state machines (payment/production/fulfilment), partial line fulfilment | P0 |
| 11 Payments & Invoices | 🟡 | Gateway-events table for replay safety; ERP SaaS webhook absent; refund/credit-note flow verify | P0 |
| 12 Frames | ✅ inventory | Model→colour/size variants unique SKU, 50×25 label, GTIN vs internal barcode | P1 |
| 13 Sunglasses | 🟡 | Claim-validation (UV/polarised) docs gate | P2 |
| 14 Products/Services | ✅ | Non-stock services must not create stock | P2 |
| 15 Lens Catalogue | ✅ | Effective-dated price matrix, compatibility rules | P1 |
| 16 Lens Stock | 🟡 | Exact power/lot/expiry (FEFO), contact-lens grids, expiry block | P1 |
| 17 Stock Balances | 🟡 | Derived on-hand/reserved/ATP/in-transit/quarantine | P1 |
| 18 Stock Ledger | 🟡 | Append-only movement table + reversal-only corrections | P0 |
| 19 Visual Display | 🟡 inventory/display.tsx only | Floor→zone→rack→tray→slot hierarchy, slot QR, scan-assign, one-unit-one-slot, count/reconcile | P1 |
| 20 Transfers | ✅ | In-transit state; no destination stock before receipt | P1 |
| 21 Workshop & Lab | ✅ | External-lab dispatch/receipt reconciliation, A5 sheet | P1 |
| 22 QC | ✅ | Checklist versions, rework → new attempt | P1 |
| 23 Dispensing | ✅ | Server-side gate: QC + full payment + sign-off (API-level negative tests) | P0 |
| 24 Repairs | 🟡 | Mandatory intake + proof-of-fix photos, estimate approval gate | P1 |
| 25 Procurement | 🟡 purchases | Purchase request→approval→PO→GRN, duplicate-GRN idempotency, returns | P1 |
| 26 Suppliers | ✅ | Bank-detail change approval | P2 |
| 27 Finance & Approvals | 🟡 | **No double-entry journals / chart of accounts / period lock**; approval queue, reversal flow | P0 |
| 28 Cash Sessions | 🟡 cashier/cashbook | Drawer open/close, variance approval, immutable closed session | P0 |
| 29 Staff Ops | ✅ staff/payroll/leave | Shifts, timesheet approval, accountant-signed payroll rules | P1 |
| 30 Communications | 🟡 | Consent per channel/purpose, quiet hours, click-open ≠ delivered, provider adapter | P1 |
| 31 Reports | ✅ | Scheduled exports, methodology, same-permission exports | P1 |
| 32 Automation Center | 🟡 (no screen) | Rules UI, dry-run, run log, retries/dedup | P2 |
| 33 Analytics | 🟡 | CLV, cohorts, forecast with confidence | P2 |
| 34 Audit Log | ✅ | Tamper-evidence, redaction check, export | P1 |
| 35 Staff Access/RBAC | ✅ roles/approvals | **MFA, session list/terminate, re-auth for high-risk roles missing** | P0 |
| 36 Billing & Tax | 🟡 settings/tax | Effective-dated HSN/SAC, invoice series per branch/FY (concurrency test), credit notes | P0 |
| 37 Security Center | 🟡 settings/security | Real checks only; never green when unrun | P2 |
| 38 Live Testing | ❌ | Read-only diagnostics + release gate page | P2 |

## 2. Storefront — 27 public pages (W01…27)
Present: Home, Shop/search, Eyeglasses, Sunglasses, Contact lenses, Computer glasses, Product, Cart/Checkout, Book eye test, Store locator, About, Contact, Login, Privacy, Terms, Returns, FAQ, Repairs, Lab, Clinic/clinical-services.
**Missing / to confirm:** Shipping & Delivery (W23), Warranty (public, W25), Prescription Disclaimer (W27), Vision Check (W16, with disclaimer), Lens Quality Check (W19), Register page (W14), Eye Examination page naming (W17). Also verify the 8-step Choose-Lens flow, server revalidation of Rx/price/stock (WEB-007), and consent/disclaimer on checkout. P0 for the three legal pages (W23/25/27).

## 3. Vision ID account — 13 sections (P01…13)
Route is `/my/*` (spec says `/account/*` → add alias/redirects). Present: dashboard, profile, family, prescriptions, orders, payments, appointments, wishlist, warranty, repairs, addresses, notifications, vision-id.
**Missing:** P13 Account & Security (sessions, logout-all, data export, account closure with retention rules, MFA). **Partial:** family guardian/adult delegation with consent evidence + revocation (no guardian/delegation tables found); signed short-lived PDF URLs; no-cache/no-index headers on private routes; identity-proof for linking (Vision ID alone is not proof).

## 4. Website Studio — 17 controls + Clinic Studio
Found: pages, clinical, coupons, branding/website/domains settings. **Not found as dedicated controls:** Homepage Studio, Header & Footer, Navigation, Product/Category/Brand/Lens managers (partly in inventory), Offers (coupons only), Store manager, Blog, Media Library, SEO Manager, Theme Manager, Form Manager, Analytics; draft→preview→publish→rollback + change log (CMS-19). P1.

## 5. SaaS platform (PLAT-001…020) — see docs/SAAS_GAP_ANALYSIS.md
Open: single console, dunning emails, entitlement metering UI, domain verification flow, tenant export/delete, consented support access UI, staff 2FA, plan checkout on website, legal pages, Razorpay SaaS webhook (`/v1/webhooks/saas-billing`).

## 6. Cross-cutting
| Area | Gap | Pri |
|---|---|---|
| Security | MFA/sessions; stale-JWT revocation test; service-role never client-side (re-audit); rotate exposed keys | P0 |
| AI OCR | Spec says offline OCR draft-only. Current build sends Rx images to a third-party AI → needs DPDP consent/notice, per-tenant opt-in, no-retention terms (D17) | P0 |
| Privacy/DPDP | Data export, correction, deletion/retention, consent log per purpose, privacy notices | P0 |
| Payments | Raw-body signature + replay table + amount/currency match on every webhook (web has one; ERP/SaaS missing) | P0 |
| Offline/PWA | ERP has sw.js; no manifest, push subscriptions, queue, conflict UI; storefront manifest file not found in /public | P1 |
| Print | Verify A5/A4/thermal/50×25 templates on real devices; reprint log | P1 |
| i18n | English only; Tamil not implemented (decision D10) | P2 |
| Testing | 72 unit + 17 SQL tests pass; Playwright config + staging workflow exist but never run; need RLS matrix for all roles (§I.4), concurrency tests, A/B tenant tests | P0 |
| Ops | Backups exist; restore drill, monitoring/alerts (Sentry), staging env, runbooks | P1 |
| UI | Design-system migration of ~120 screens, responsive QA, WCAG 2.2 AA audit | P1 |

## 7. Non-code decisions that block "production ready" (PRD §20)
Optometrist sign-off on Rx rules (D01–D04); accountant sign-off on GST/HSN/payroll (D06); legal: terms/privacy/DPA, merchant-of-record (D07/D08/D17); printer/scanner matrix (D16). The PRD itself says do not label production-ready without these.

## 8. Suggested build order
1. **Safety/money (P0):** MFA+sessions, webhook replay table, journals+period lock, cash sessions, order state machines, dispensing gate tests, contact-lens Rx, measurements, DPDP + legal pages, AI-OCR consent.
2. **Operational (P1):** tasks, display hierarchy, lens-stock lots/FEFO, stock ledger, procurement flow, repairs photo gates, quotes approval, communications consent.
3. **Commerce/site (P1):** missing W pages, P13 account security, Studio controls, PWA/offline, print QA.
4. **Growth (P2):** automation UI, analytics, security/live-testing screens, Tamil.
5. **Always:** run `pnpm build`, Playwright, RLS role matrix; get specialist sign-offs.
