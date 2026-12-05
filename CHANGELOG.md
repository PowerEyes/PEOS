## p16 — spreadsheet import/export, KPI dashboard, PWA push, Phase 7 migrations

- **Product spreadsheet import/export**: CSV and XLSX/XLS on Inventory — template download, header-alias mapping, duplicate SKU/barcode detection, and a preview showing create/update/skip per row *before* anything is written (default is skip duplicates). Capped at 4 MB / 2000 rows. New `xlsx` dependency; logic in `apps/erp/src/lib/{product-sheet,xlsx-server}.ts`.
- **Bulk entry**: typed grid with inline validation and per-row problem messages, draft restore after reload, auto SKU, undo, Ctrl+Enter save.
- **KPI dashboard** (`/reports/kpi`): net sales, gross profit/margin, orders, AOV, branch and category sales, inventory valuation, dead stock, turnover, pending orders, outstanding balance, new vs returning customers, prescription-to-sale conversion, remake rate and staff performance — with date/branch filters, period-over-period deltas, alerts, CSV export and print.
- **Push + PWA**: `web-push` send route (`/api/push/send`), per-device notification toggle, install banners on web and ERP, and a service worker that now excludes Rx/account/PDF/auth responses from the cache.
- **Homepage redesign**: new `HomeIcons`, `HeroSlider` updates, `manifest.json`; migration `20270302000100_homepage_redesign_and_push.sql`.
- **Migrations reconciled**: 28 release migrations moved out of `supabase/migrations-archive/` into `supabase/migrations/`, so `pnpm verify:migrations` now validates them (173 unique versions, no duplicate content).
- **Settings**: `@poweros/settings` gains public/server/module schemas; company, branding, policy and website writes now go through the governed writer (owner-only keys, `proposeSettingChange` → `approveSettingChange`).
- **Print**: prescription and tax-invoice sheets aligned to the reference layouts (`dmyTimeMer`, underlined title, redesigned paid stamp); hydration hardening in the ERP and web root layouts.
- **Fix**: `packages/settings/src/*` used extensionless relative imports, which made `apps/erp/tests/module-routes.test.mjs` fail at HEAD; all 19 specifiers now carry an explicit `.ts`.
- **Tests**: 28 → 33 test files and 110 assertions green (`pnpm test:unit`) — new `product-sheet`, `print-brand`, `service-worker`, `settings-write` and `preflight` suites, plus an extended `rx-ocr`.
- Not done here: the Playwright suite (it needs a real login), and 17 of the 30 changed code paths still have no test — they are UI and server actions that only an end-to-end run covers.

## p15 — print fixes, brand sync, KPIs
- Fixed hydration error on all A5 prints (style tag now injected as raw CSS).
- "Examined by" autofills with the logged-in user (Rx screen, POS Rx drawer; server falls back to the saver's name if blank).
- POS "New sale" now renders at body level (app header/sidebar no longer show above it).
- Company logo saved in ERP shows on the website header (https URLs; a Studio-uploaded image still wins); header/footer brand name always follows the ERP company name. Migration 20270114 exposes brand_logo_url to the public view.
- components/PageKpis.tsx: KPI strips on Sales, Customers, Prescriptions, Repairs, Inventory, Suppliers.

## p14 — A5 landscape print kit
- New shared layout (components/print/A5Sheet.tsx, lib/print-brand.ts): A5 landscape, logo box, centred business block, underlined title, "For <business> (<person>)" foot; multi-page flow.
- Moved onto it: prescription (ERP + customer portal), tax invoice / bill of supply / quotation, receipt, credit note, repair card, lab job card, appointment slip, buying list, subscription invoice. Payslip and sticker labels untouched.
- Branding is now looked up by the document's own org (the old `organizations limit 1` could pick another tenant on public links).
- docs/STAGING_TEST_PLAN.md added.

## P0 safety & money (2026-11-30)
- DB: webhook replay ledger (`payment_webhook_events`, `record_webhook_event`), double-entry journals with period lock and reversal-only corrections, cash sessions (float → count → variance approval, immutable when closed), server-side order release gates (client cannot mark ready/delivered or edit paid totals), contact-lens Rx (BC/DIA/fit, optometrist approval), optical measurements (PD reconcile, lock after lab), privacy requests + AI-OCR consent log, legal page seeds (shipping, warranty, prescription disclaimer). Test: `supabase/tests/p0_safety.sql` (48 checks); all 18 SQL suites pass.
- Web: retail Razorpay webhook now uses the replay ledger; new ERP `/api/razorpay/webhook` for SaaS subscriptions (set `RAZORPAY_WEBHOOK_SECRET`, event `payment.captured`).
- AI OCR: explicit consent required (server-enforced, logged) in storefront and ERP.
- ERP: real MFA (TOTP enrol, login challenge `/mfa-verify`, sign out other/all devices, change password) on Settings → Security; Cash sessions page.
- saas-website: Terms, Privacy, Refund pages (template text — counsel must review), footer links, cookie notice.
- Not built yet: UI screens for journals/period close, contact-lens Rx, measurements and privacy requests; order state machines beyond the release gate.

## Order states in Workshop, Inbox, Finance
- **Workshop**: each lab card and the job window show the parent order's payment / production / hand-over pills, plus "Balance ₹X due before hand-over" when unpaid.
- **Inbox**: new "Ready to hand over" (paid → collect, otherwise amount due first) and "Waiting for lenses" boxes.
- **Finance**: "Order pipeline" card: ready-but-unpaid (cash stuck), ready and paid, waiting for lenses, in workshop/QC, part paid, with amounts to collect.
- Remaining screens still on the old statuses: branch performance, accountant export (kept as is on purpose: accounting uses the legacy status).

## Order states everywhere + go-live tooling
- **Website orders** (ERP) shows payment / production / hand-over pills on each order card.
- **Customer portal** ("My orders") and **Track order** show plain-language progress: waiting for lenses, lenses being made, quality check, glasses made, balance payable, ready for pickup, handed over. Production state is read with the service role for the customer's own orders only (customers cannot read lab data).
- **`scripts/preflight.mjs`**: validates a deployment's env vars (missing, placeholder, too-short secrets, wrong keys, half-configured features, test vs live Razorpay) without printing secrets.
- **`scripts/smoke.mjs`**: black-box checks against a deployed site (pages load, crons and webhook closed, no data leaks).
- **`docs/GO_LIVE_RUNBOOK.md`**: ordered build / env / cron / provider / live-test steps. `apps/saas-website/vercel.json` now schedules the billing-reminder cron.
- Not done here (needs your accounts or a network): `pnpm install && pnpm build`, live Razorpay, Drive and OCR tests, and setting secrets and crons.

## Website controls, push notifications, data export
- **Website → Blog / Offers / SEO / Media** (new ERP screens; buttons on the Website page). Blog: draft/publish, cover image, tags, SEO box with search preview. Offers: scheduled start/end, coupon code, badge, button link; expired offers show as Expired. SEO: site-wide title/description/share image, per-page overrides, "hide from Google" switch (also closes robots.txt). Media: upload (auto-resized), copy link, in-use/unused marker, delete with warning.
- **Storefront**: reads those SEO fields. Also fixed the blog article page, which queried columns that do not exist (`published`, `author_name`, `reading_time`) and so never opened; it now works from the real columns and shows a computed reading time.
- **Push notifications**: per-device opt-in on Settings → Security. Alerts for "task assigned to you" and "lab order ready" (queued by database triggers, delivered by `/api/cron/push` every 5 minutes). Needs `npx web-push generate-vapid-keys` and the four VAPID env vars; new dependency `web-push` (run `pnpm install`). Vercel Hobby only allows daily crons: use Pro or call the route from an external scheduler.
- **Data export**: Settings → Backup → "Download all my data" (owner/admin) now limited to 3 per hour and logged; export history shown. Backups and exports exclude push keys.
- Tests: `p10_studio_push.sql` (15 checks).

## Consent gate, signup plan, dead security stub
- **Message consent**: every WhatsApp send now checks the customer first (`message_gate`). Order/repair/receipt updates always allowed; reminders unless the customer opted out; offers, referral, birthday and greetings only with a recorded opt-in. A blocked message cannot be sent; staff can record in-store consent in one click. Each send is logged (`message_log`). The customer form's WhatsApp checkbox now writes dated consent history (it was never recorded before). Free-text messages count as reminders. This is a staff-side check: messages still open in WhatsApp, so a staff member can bypass it by typing directly in WhatsApp.
- **Signup plan**: the plan chosen on the pricing page now becomes the trial plan (public, active, priced plans only; otherwise the default). `provision_self_serve_org` takes an optional plan code.
- Removed the unused Settings security stub (checkboxes that saved nothing and were not shown anywhere); the real Security page (2FA, devices, password, support-access log) is unchanged.
- Tests: `p9_consent_signup.sql` (19 checks).

## Studio, offline queue, order states
- **Order states in Sales**: the Sales list and order drawer now show the derived production (awaiting lens / in workshop / in QC / lab done) and hand-over (ready / part / handed over) states next to the old status.
- **Website Studio versions** (Website → Pages & Guides): *Save draft* (live site untouched), *Publish*, *Discard draft*, text *Preview*, and per-page *History* with one-click *Restore*. Every content change is logged (last 50 per page, who/when). Drafts are admin-only and stored apart from the public pages table. Migration `20270111000000`, test `p8_studio.sql` (17 checks).
- **Offline queue**: cash orders and quotations taken while offline are saved on the device (IndexedDB) and synced automatically on reconnect, idempotent (no duplicate sales). Rejected syncs land on the Offline Sync screen as *Needs attention* with Retry / Discard. Service worker now caches only static build files and shows an offline fallback page; authenticated pages are never cached.

## Platform operations batch
- **Metrics** (`/platform/metrics`): real MRR/ARR (paying companies only — the old overview wrongly counted trials), ARPU, new/churned companies and MRR, logo and revenue churn, 90-day trial conversion, 6-month collected vs refunded. Churn comes from a new `subscription_status_history` table (filled by trigger; history starts at install).
- **Support access** (`/platform/support-access`): all break-glass grants with reason, staff, state. Company owners/admins see their own grants (reason + time, no staff identity) under Settings → Security. No "log in as customer" by design.
- **Limit overrides**: per-company limits/feature switches with required note and optional expiry (`org_entitlement_overrides`, merged inside `resolve_entitlements`; never lifts a suspension/expiry). Editor on the company page; audited.
- **Offboarding & export**: super-admin starts offboarding (suspends, ≥7-day grace), downloads a full export, then — only after grace + export + typed company name — `purge_org` deletes all rows and login accounts (all-or-nothing, logged in `org_purge_log`).
- **Logs** (`/platform/logs`): payment-webhook events with failed-only filter and one-click replay (re-verifies with Razorpay); email log (90-day retention, pruned by the daily cron). Webhook settlement moved to `lib/saas-settlement.ts`.
- Tests: `supabase/tests/p7_platform_ops.sql` (35 checks).

## Payroll, Drive backup, bank reconciliation (2026-11-26)
- Payroll: salary structures, monthly runs, finalise, mark paid, printable payslips, "My payslips".
- Backup: nightly Google Drive backup (OAuth drive.file), manual backup, direct download, run history.
- Bank reconciliation: CSV import, auto/manual matching to non-cash cashbook entries.
- Razorpay: subscription payments are checked against the gateway's captured amount; webhook checks the quoted amount.
- Website controller: header/footer/menu links are validated against real routes and active pages.
- Removed placeholder pages (Security, Leave, Attendance, Offline sync); Integrations shows real status; remaining "Power Eyes" defaults removed.

# Changelog

All notable changes to PowerOSC are documented here.

## [Unreleased]

### Added
- `DESIGN.md` — shared design system (General Sans + JetBrains Mono, navy/gold palette)
- `CLAUDE.md` — design system reference for AI-assisted development
- `docs/API.md` — API reference for web and ERP routes
- `docs/ARCHITECTURE.md` — system architecture overview
- `IMPROVEMENT_REPORT.md` — DX + design audit findings
- `.github/workflows/ci.yml` — CI pipeline (typecheck, lint, unit tests)
- `.github/ISSUE_TEMPLATE/` — bug report and feature request templates
- `.github/PULL_REQUEST_TEMPLATE.md` — PR template
- Settings control plane foundation, Phase 2 resolver-backed ERP consumers and Phase 0 closure SQL/tests (all supplied only; no migration applied)

### Changed
- Replaced Inter + Playfair Display with General Sans across both apps
- Updated `.gitignore` to ignore `.playwright-mcp/`, `.env`, `.env.local`
- Added `dev:web` and `dev:erp` scripts to root package.json
- Settings write authority is now documented as per-key catalog authority (`admin` = company manager, `branch_manager` = branch manager; owner-only keys remain owner-only)
- Tracked scripts read secrets from `process.env.*`; RLS-off diagnostics require an explicit disposable-environment flag; stale build caches purged

### Fixed
- Removed committed `tsconfig.tsbuildinfo` files from git tracking
- Fixed duplicate `.card` CSS class definition in `globals.css`
- Supplied forward fixes for the grants allowlist, `place_sale`, Rx approval conflict, duplicate phone merge and `next_code` org binding (awaiting staging verification)

## [Build 6] — Finance & GST (2026-11-22)

### Added
- GST ledger (output ITC vs input ITC)
- Credit notes with GST reversal and stock return
- Invoice PDF with HSN, CGST/SGST/IGST breakdown
- Bill of Supply (GST off) vs Tax Invoice (GST on)
- Period close/lock for GST liability

## [Build 5] — Lab & Workshop (2026-11-21)

### Added
- Lab order auto-creation from lens lines
- Workshop board with flow: To buy → Ordered → Received → Edging → Fitting → QC → Ready → Delivered
- GST switch (inclusive/exclusive pricing)
- Inline customer creation in POS
- Settings: business profile, branch lifecycle, GST defaults, staff rules

## [Build 4] — POS & Sales (2026-11-20)

### Added
- POS as full-screen overlay
- Camera barcode scanning (@zxing)
- Lens index and add-ons management
- Discount approval workflow (staff limit → owner/admin)
- Payment processing with balance validation
- Quotations with conversion to orders

## [Build 3] — Inventory (2026-11-19)

### Added
- Product catalog with variants (frames, sunglasses, lenses)
- Stock tracking per branch
- Lens packages and options
- Barcode generation (jsbarcode)
- `power_eligible` flag for lens selection CTA

## [Build 2] — Prescriptions & OCR (2026-11-18)

### Added
- Prescription page with photo OCR
- A5 print layout for prescriptions
- Ctrl+K command palette
- Toast notifications
- Skeleton loading
- Count-up KPI animations
- Mobile bottom navigation
- Branch cookie persistence

## [Build 1] — Foundation & Customers (2026-11-17)

### Added
- Monorepo (Turborepo + pnpm): apps/erp, packages/ui
- Supabase: tenancy, branches, approved-staff profiles, customers
- PowerOS shell (sidebar, branch switcher, mobile drawer)
- Dashboard, Customers (Add drawer, Customer 360 modal)
- RLS policies for multi-tenant data isolation
## Production-readiness pass (PEOS-main_4)
**Database**
- Fresh install now works: unique migration versions (see docs/MIGRATION_VERSION_CHANGES.md), two ordering fixes, settings control-plane SQL errors fixed, superseded baseline files moved to docs/sql/baseline-superseded.
- Fixed: a clinician's edit of a prescription was rejected by its own approval guard; the legacy approval backfill could re-approve edited prescriptions; payslips charged professional tax on zero pay.
- New: provision_self_serve_org (website signup) and provision_org_for_owner (platform console) — organisation + trial on the real billing engine + first branch + owner, atomic and service-role only.
- Tests: 17 SQL suites pass on a fresh database (new: provisioning.sql; e2e_flow.sql); staging-only data check moved to supabase/tests/staging.
**Apps**
- Website signup no longer inserts raw rows (owner could not log in to the ERP, no trial, no branch); rate-limited; email-service failure no longer fails signup; password minimum 8.
- Removed the second, unverified Razorpay checkout from the marketing site (and its hardcoded prices / localhost links): subscription is managed in the ERP's single billing engine; pricing comes from the database.
- Platform console "new organisation" now provisions a usable company (it created a bare row before).
- Removed dead/dangerous routes: web /api/signup and /api/demo (wrote to tables that do not exist), ERP section-payments.tsx; merged duplicate saas-website config files; fixed dead link /eye-test/booking.
- Free AI prescription reader (Gemini/Groq/OpenRouter) ported into this tree: ERP Settings → AI prescription reader.
**Repo hygiene**
- Root one-off scripts (including one that disabled RLS) moved to scripts/dev-archive; debug scripts to scripts/debug-archive; audit reports to docs/reports; qa-anon no longer embeds a key.

## P0 screens
- ERP: Journals & period lock (`/finance/journals`), Contact-lens Rx (`/contact-lens-rx`), Measurements (`/measurements`), Privacy requests (`/privacy-requests`); shared `CustomerPick`; nav entries added.

## P1 ops batch
- Daily tasks (`/tasks`, table `tasks`: block-with-reason, evidence-to-complete, manager-only reassignment, RLS).
- Repairs: DB gate — intake photo before in_progress, proof-of-fix photo before ready.
- Consent events gain `purpose`; `has_consent(customer, channel, purpose)` helper (not yet wired into senders).
- Test: `supabase/tests/p1_ops.sql`.

## P1 ops batch 2
- Stock: ledger is append-only (reversal-only corrections, `/stock-ledger`); lots & expiry with FEFO consumption, quarantine and `stock_balances` view (`/stock-lots`).
- Procurement: atomic, idempotent goods receipt `receive_po_goods` (row lock, over-receipt blocked, duplicate key is a no-op); purchases action now calls it.
- Display: floor→zone→rack→tray→slot hierarchy, one unit per slot / one slot per unit, release with reason (`/display-slots`).
- Repairs: customer estimate approval (`approve_repair_estimate`) required before work starts when charges > 0.
- Storefront: /vision-check, /quality-check, /register (→ login sign-up); customer `/my/security` (password, TOTP, sessions, data export / closure requests).
- ERP: web app manifest + icons (installable PWA).

## P1 ops batch 3
- Lens power-grid stock (`/lens-stock`): exact SPH/CYL/AXIS/ADD per lens package or contact-lens product, 0.25 steps, reserve/release, append-only movement log.
- Purchase requests (`/purchase-requests`): request → manager approval (not self) → convert once to a draft PO with computed totals.
- Three order states (payment / production / fulfilment) as view `sale_order_states`; partial line hand-over via `fulfil_sale_line` (same gates as delivery); `/order-board`.
- Test: `supabase/tests/p2_ops.sql`.

## Power stock ↔ lab flow
- Lab-order creation reserves exact-power lenses per eye from branch power stock; fully reserved orders skip to "received" (audit event written). Consumed at edging, released on cancel. Stock arrival fills waiting orders oldest-first. Allocation failures never block a sale. Lens-stock page lists waiting orders; workshop shows stock state. Test: `supabase/tests/p3_ops.sql`.

## SaaS website batch 1
- Password reset on the website (`/auth/forgot-password`, `/auth/reset-password`; generic responses, rate-limited, token kept out of history).
- Trial/dunning reminders: `due_billing_reminders()` + `mark_billing_reminder()` queue, daily cron route `/api/cron/billing-reminders` (CRON_SECRET), dashboard trial/past-due banner. Test: `supabase/tests/p4_billing_reminders.sql`.
- Pricing: signup CTA, GST note, comparison table, FAQ. New pages: /features, /security, /how-it-works; sitemap.xml and robots.txt.

## Platform security + single console
- Platform staff: mandatory two-step verification (enrol at `/platform-2fa`, verify at `/mfa-verify?next=/platform`), optional IP allowlist (self-lockout prevented; `PLATFORM_IP_ALLOWLIST_DISABLE=1` is the emergency override), super-admin 2FA reset, "sign out everywhere". `PLATFORM_REQUIRE_2FA=false` disables the gate (dev only). All platform pages AND server actions go through the gate.
- `apps/saas-platform` retired: pages forward to ERP `/platform`, all its API routes return 410 (so nothing bypasses the new gate).

## Coupons, refunds, dunning, checklist, help centre
- Coupons (`/platform/coupons`; percent/amount, plan-restricted, max redemptions, once per org, voided invoices free the redemption; 100% discounts refused) applied at ERP checkout with live preview.
- Refunds/credit notes against paid invoices from `/platform/billing` (Razorpay refund API; DB cap so credits never exceed the invoice; failed refunds recorded, nothing assumed); billing/super_admin only, audited.
- Dunning cadence: reminders at 0/3/7 days past due plus grace-ending, on top of trial reminders.
- Activation checklist on the dashboard from real data (`setup_progress()`), alongside the existing setup wizard/go-live.
- Help centre: 16 guides, searchable in-app (`/help`) and public on the website (`/help`, in sitemap). Source of truth `packages/business-rules/src/help-articles.ts`; run `node scripts/sync-help.mjs` after editing (unit test fails if copies drift).
- Tests: `p5_coupons_credits.sql`, `p6_setup_progress.sql`, `help-articles.test.mjs`, `platform-guard.test.mjs`.
