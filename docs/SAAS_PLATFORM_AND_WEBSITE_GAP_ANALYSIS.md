# SaaS Platform & SaaS Website Gap Analysis

**Date:** 2026-11-29  
**Scope:** `apps/saas-platform`, `apps/saas-website`, the Supabase schema/migrations that support them, and the shared email/billing/identity contracts between them and ERP.  
**Deployment context:** New Supabase project `mbpkfzmruxwsprgrkmwq`, baseline migrations applied, no seed data. Apps run on `3000` (storefront), `3001` (ERP), `3002` (SaaS platform), `3003` (SaaS website), `4000` (email service). OCR on `8000` is unavailable.

---

## 1. Executive summary

The two SaaS apps are **early prototypes**, not production SaaS products.

| App | Current maturity | What actually works today | Overall gap |
|---|---|---|---|
| SaaS platform (`3002`) | **2/10** | Login, organisation list/create/status edit, read-only billing, basic support tickets, platform invitation create/revoke | No role enforcement, no usable invitation acceptance for new admins, no audit log, no real analytics, no lifecycle/billing actions, no API keys/webhooks/feature flags |
| SaaS website (`3003`) | **3/10** | Landing page, DB-driven pricing page, lead form, signup/login/verify-email, 7-step onboarding form, dashboard stub, Razorpay checkout attempt | Checkout writes the wrong billing tables, no real customer portal, no content/legal/SEO layer, broken auth/session handling, no self-serve billing lifecycle |

The **top 10 blockers** before any real selling can start:

1. No canonical billing engine — website writes `subscription_plans` / `organization_subscriptions`, ERP enforces `billing_plans` / `org_subscriptions`.
2. No platform authorization — every platform API only checks “has session”, not “has permission”.
3. Platform invitation acceptance is unusable — the accept page is behind the login it is meant to grant.
4. No audit trail for platform mutations.
5. Service-role key is used directly in browser-adjacent apps and is present in local env files without a workspace-wide `.gitignore`.
6. ~~Website stores a ~1 hour Supabase access token in an 8 hour cookie with no refresh.~~ **Resolved on the website:** middleware now rotates the refresh token and writes new cookies on every request; ERP already used `@supabase/ssr` refresh rotation. Expiry warning/re-auth UI is still open.
7. Checkout has no webhook, idempotency, receipt, tax, refund, dunning, or correct yearly term.
8. `SECURITY DEFINER` functions are blanket-granted to `authenticated`; the active hardening allowlist was never applied.
9. ~~Membership sync is inconsistent — most provisioning paths create ERP `profiles` but not `organization_members`, which the website reads.~~ **Resolved:** bidirectional triggers and a backfill now reconcile both sides (see `SH-P0-08` / `DB-H2`).
10. Email service is unauthenticated by default, exposes an in-memory `/messages` endpoint, and has no durable outbox/templates/provider.

Everything below is written as a buildable checklist. IDs are stable so they can be turned into issues directly.

### Implementation progress (updated 2026-11-29)

First build-order block is in progress on `apps/saas-website`:

- **W1 done** — checkout now writes the canonical `billing_plans` → `subscription_invoices` → `org_subscriptions` path, verifies Razorpay signatures server-side, and settles through `settle_subscription_payment()`.
- **W2 mostly done** — `/billing` portal has plan status, cancel/resume, usage vs limits, plan-change checkout and PDF invoice downloads. Coupons and prorated plan changes are live; payment-method vaulting and recurring mandates remain open.
- **W3 mostly done** — forgot/reset password, change password, TOTP enrollment/verify/disable, login-time MFA enforcement, recovery-code UI and a Google OAuth flow are wired. Google and recovery codes must be enabled in Supabase Auth before those buttons work.
- **W4 done** — trial banner, dunning state, failed-payment webhook, grace-window tracking, T-3/expiry emails, `expire_trials()` and enforced read-only mode are live via `/api/cron/lifecycle`.
- **W5 done** — monthly/annual toggle, comparison table, FAQ and GST-inclusive pricing note are live on `/pricing`.
- **W8 done** — Terms, Privacy, Refund/Cancellation, DPA and a cookie-consent banner are live.
- **P1 done** — `apps/saas-platform` now redirects every legacy route to the canonical ERP `/platform` console; navigation is role-filtered.
- **P3 mostly done** — `/platform/dunning` shows grace/failed/reminder state and supports sweep, remind, suspend/reactivate and credit-note actions; scheduled retries and cron remain open.
- **P9 mostly done** — platform roles include support/finance/engineer/read-only, with MFA requirement, IP allowlist, session-timeout controls, other-session revocation and an active session inventory with per-session revoke. SSO/SAML and SCIM remain open; website recovery codes are wired but disabled in the live Auth project.
- **W6/W7 done** — product, solutions, why-us, about, security, integrations, FAQ and accessible demo scheduler pages are live.
- **W11 done** — help centre, searchable FAQ and live status page/API are live.
- **W13 done** — dashboard has banners, stats, checklist, invoices, usage and quick actions; `/support` provides ticket create/reply/status, and the dashboard Organisation switcher scopes dashboard, billing and support.
- **W9 done** — sitemap, robots, per-page canonical/OG/Twitter metadata, generated OG image/favicon, Organization/SoftwareApplication/FAQPage JSON-LD and optional Plausible analytics are live; conversion-event taxonomy and A/B tests remain open.
- **P3 scheduler done** — `.github/workflows/lifecycle-sweep.yml` runs the protected lifecycle endpoint hourly, with `pnpm lifecycle:sweep` for manual runs. GitHub variable/secret configuration is still required.
- **W1/W2 coupons + proration done** — `billing_coupons`, `coupon_redemptions`, `preview_coupon()`, `redeem_coupon()` and `calculate_plan_change()` back a coupon field on `/subscribe` and a `/billing` plan-change link. Invoice rows now carry subtotal, discount, credit and billing reason; settlement replaces the old term on plan changes instead of extending it.
- **SH-P0-08 / DB-H2 membership sync done** — `profiles` and `organization_members` now sync bidirectionally via triggers; an idempotent service-role `reconcile_identity_memberships()` backfills both sides, and existing live rows were reconciled.
- **WEB-P0-02 / website refresh sessions done** — root middleware rotates Supabase access/refresh tokens and persists them into the same request; `getSiteSession()` verifies via `setSession()`. ERP already used `@supabase/ssr` rotation.
- **SH-P0-07 / DB-C1 grants hardening done** — the 13-signature service-only allowlist is applied and asserted on live; the new membership-sync definer functions are tenant-denied too.
- **P9 session inventory done** — `/platform/security` lists active Supabase sessions for platform staff and supports per-session revoke via service-role RPC; the caller's own session is protected.
- **W1/W2, W3, W10/W12/W14/W15 and remaining shared SH-P0 items remain open.**

See `docs/SAAS_SELLING_FOUNDATION_PROGRESS.md` for configuration and verification details.

---

## 2. Benchmarks used

### Production SaaS control plane baseline

Benchmarked against the capability shape of Stripe Billing, Vercel/Netlify team dashboards, WorkOS/Auth0 organisation management, and Shopify admin:

| Capability | Real-world expectation |
|---|---|
| Identity | Email/password + OAuth, email verification, password reset, MFA, SSO/SAML/OIDC, SCIM, session inventory, revoke, audit |
| Authorisation | Role matrix, server-enforced permissions on every page/API/action, separation of duties, break-glass logging |
| Tenant lifecycle | Search/filter/paginate, detail view, owner/members, plan, status, suspend/cancel/delete, reason codes, impersonation with banner |
| Billing | One canonical plan catalogue, subscriptions, trials, invoices, payment methods, tax, proration, refunds, dunning, usage metering, reconciliation |
| Analytics | MRR/ARR, signups, activation, churn, retention, trial→paid, plan mix, usage, date ranges, drill-down |
| Support | Tickets with detail page, assignment, priority, SLA clock, internal notes, tenant replies, attachments, CSAT |
| Audit/compliance | Append-only audit log, actor/target/metadata, filters, export, retention, failed-auth log, privacy tooling |
| Integrations | API keys, signed webhooks, delivery logs/retries, feature flags, health status |
| Operations | Loading/error/not-found boundaries, responsive layout, accessibility, tests, observability |

### Real SaaS selling website baseline

Benchmarked against Shopify, Stripe, Linear, Notion and Vercel marketing sites:

| Capability | Real-world expectation |
|---|---|
| Site structure | Home, product/features, solutions, pricing, FAQ, about, contact, trust/security, integrations, blog/docs/resources, changelog, status |
| Pricing | One source of truth, monthly/yearly toggle, comparison matrix, currency/tax handling, clear trial/auto-renew disclosures, consistent CTAs |
| Funnel | Lead capture with confirmation + sales follow-up, self-serve signup, email verification, resend, checkout, receipt |
| Customer portal | Account, org, members, subscription, invoices, payment method, plan change, usage vs limits, support, cancellation |
| Proof | Real metrics, logos, testimonials, case studies, security/compliance badges |
| Legal | Privacy, terms, refund/cancellation, DPA, cookie consent, GDPR, terms acceptance logging |
| SEO | Per-page metadata, OG/Twitter, canonical, robots, sitemap, JSON-LD, favicon, hreflang if multi-region |
| Analytics | Event taxonomy, funnel tracking, conversion events, A/B tests |
| UX | Server-rendered fast pages, responsive, accessible labels/focus/contrast, loading/error states |

---

## 3. Current state inventory

### SaaS platform routes

| Route | Source | Current behaviour |
|---|---|---|
| `/login` | `apps/saas-platform/app/login/page.tsx` | Email/password login; no reset/MFA/SSO; loses `next` |
| `/` | `app/(platform)/page.tsx` | Dashboard with service-role reads; “Total Organisations” is `.limit(10)`; hardcoded live labels |
| `/organisations` | `app/(platform)/organisations/page.tsx` | List + free-text search; no pagination/sort/filter validation |
| `/organisations/new` | `app/(platform)/organisations/new/page.tsx` | Creates org + hardcoded 14-day trial |
| `/organisations/[id]` | `app/(platform)/organisations/[id]/page.tsx` | Edits free-text `status` and `plan`; no lifecycle/impersonation/members/activity |
| `/billing` | `app/(platform)/billing/page.tsx` | Read-only; MRR from `organization_subscriptions` / `subscription_plans` |
| `/support` | `app/(platform)/support/page.tsx` | Basic ticket list/create; no detail, assignment, SLA, replies UI |
| `/admin/invitations` | `app/(platform)/admin/invitations/page.tsx` | Create/revoke invitations; arbitrary role/status accepted |
| `/admin/invitations/accept` | `app/(platform)/admin/invitations/accept/page.tsx` | Behind protected layout; unusable for new admins |

### SaaS website routes

| Route | Source | Current behaviour |
|---|---|---|
| `/` | `app/(website)/page.tsx` | Client-only landing page; “View Pricing” incorrectly goes to `/auth/signup` |
| `/pricing` | `app/pricing/page.tsx` | DB-driven via `public_plans()`, ISR 300s; CTAs go to `/contact`/hardcoded subscribe allowlist |
| `/contact` (`Get started`) | `app/contact/page.tsx`, `form.tsx` | Lead form only; no contact details; no confirmation email |
| `/subscribe` | `app/(website)/subscribe/page.tsx` | Auth-gated, hardcoded plans, raw Razorpay checkout |
| `/auth/signup` | `app/(website)/auth/signup/page.tsx` | Signup, then redirects to verify-email with no token |
| `/auth/login` | `app/(website)/auth/login/page.tsx` | Login; open redirect via `next=//evil.com` |
| `/auth/verify-email` | `app/(website)/auth/verify-email/page.tsx` | Token exchange; no TTL/used enforcement in custom table |
| `/onboarding` | `app/(website)/onboarding/page.tsx` | 7-step form; steps 4 and 5 are informational only; several fields discarded |
| `/dashboard` | `app/(website)/dashboard/page.tsx` | Stub; broken ERP URL; split session cookie |
| `/_legacy` | `app/_legacy/page.tsx` | Orphan stale homepage |
| `POST /api/lead` | `app/api/lead/route.ts` | Stores lead via service role; no email/CRM handoff |
| `POST /api/subscribe` + `/confirm` | `app/(website)/api/subscribe/*` | Writes legacy billing tables; no webhook/idempotency; yearly becomes 1 month |

### Data engines that must be reconciled

| Concept | ERP/canonical path | Website/platform path | Result |
|---|---|---|---|
| Plans | `billing_plans` | `subscription_plans` | Two catalogues, different ids/prices |
| Subscription | `org_subscriptions`, `settle_subscription_payment()` | `organization_subscriptions` | Billing state invisible to ERP |
| Status vocabulary | `trialing`, `active`, `past_due`, `cancelled` | free text `trial` / `active` | Metrics disagree |
| Tenant membership | `profiles` + `organization_members` | website reads `organization_members` | Most provisioning paths never insert members |
| Platform admin | `public.platform_users` | `is_platform_admin()` includes `read_only` | Authorization ambiguity |

---

## 4. Consolidated foundation gaps (build first)

These are shared by both apps; build them once.

### SH-P0 — Critical

- [ ] **SH-P0-01 — One canonical billing engine.** Make `billing_plans` + `org_subscriptions` authoritative. Turn `subscription_plans` into a view/sync and migrate website checkout to the same API. *(See `WEB-P0-01`, `PLAT-H15`, `DB-C3`, `DB-H3`.)*
- [ ] **SH-P0-02 — Server-enforced RBAC.** Introduce `requirePlatform(roles)` and a role matrix; call it on every platform page, API and mutation. Never trust `session.role` for display only. *(See `PLAT-C03`, `DB-C2`.)*
- [ ] **SH-P0-03 — Platform invitation acceptance.** Move `/admin/invitations/accept` outside the protected layout; public token flow creates/links the Supabase user and `platform_users` row, then redirects to login. *(See `PLAT-C02`.)*
- [ ] **SH-P0-04 — Audit every mutation.** Log login, org create/update/status, plan change, invite create/accept/revoke, lead status, ticket create/reply/status with actor/target/metadata. Add `/admin/audit`. *(See `PLAT-C04`, `PLAT-H27`, `DB-H4`.)*
- [ ] **SH-P0-05 — Secrets and service-role containment.** Rotate the exposed service-role key, add workspace `.gitignore`, run secret scanning, and restrict service-role usage to server-only modules with documented actor context. *(See `PLAT-C05`, `PLAT-C06`, `WEB-P2-47`.)*
- [x] **SH-P0-06 — Durable email outbox.** `public.email_outbox`, idempotent enqueue, retry worker, console/webhook/Resend adapters and server-rendered templates are live for verification, invites, leads, receipts, trial expiry, dunning and support. Bounce/complaint suppression remains open. *(See `WEB-P1-08`, `PLAT-M06`, `DB-H5`, `DB-H6`.)*
- [x] **SH-P0-07 — Fix `SECURITY DEFINER` grants.** `20270101000000_complete_grants_allowlist.sql` was applied to live; all 13 signatures are tenant-denied and service-role-granted, with an in-migration assertion plus the `rls_audit.sql` structural assertion. The two new membership-sync trigger functions were also closed to tenant roles by `20270201080001_identity_sync_grants.sql`. *(See `DB-C1`.)*
- [x] **SH-P0-08 — Membership sync.** `20270201080000_identity_membership_sync.sql` adds bidirectional triggers: profile inserts/updates create or update a portal membership, and membership inserts create an approved ERP profile when the user has no profile elsewhere. `reconcile_identity_memberships()` is the idempotent service-role backfill; live rows were reconciled and a temporary membership→profile round trip was verified and removed. *(See `DB-H2`.)*
- [x] **SH-P0-09 — Consolidate Next configs.** Duplicate `next.config.mjs` files were removed and security headers now live in the active `next.config.js` for each app. Tailwind/PostCSS deduplication remains a separate tidy-up. *(See `WEB-P1-01`, `WEB-P2-41`, `WEB-P2-42`.)*

### SH-P1 — High

- [ ] **SH-P1-01 — Unified session model.** Refresh-token rotation is now live in both apps: ERP uses `@supabase/ssr` and the website uses root middleware that calls `auth.setSession()` and persists rotated cookies. The remaining work is an expiry warning/re-auth prompt and shortening the org/consent cookie TTLs. *(See `PLAT-C01`, `PLAT-H01`, `WEB-P0-02`, `WEB-P2-11`.)*
- [ ] **SH-P1-02 — Canonical config for URLs.** Use server-configured `NEXT_PUBLIC_WEBSITE_URL` / `NEXT_PUBLIC_PLATFORM_URL` / `NEXT_PUBLIC_ERP_URL`; never derive verification links or redirects from `Origin`/query string. *(See `WEB-P1-03`, `WEB-P1-16`, `PLAT-M07`.)*
- [ ] **SH-P1-03 — Email/auth policy decision.** Decide between Supabase built-in confirmations and custom `email_verifications`; update `supabase/config.toml`, add 3002/3003 redirect URLs, configure SMTP before raising rate limits. *(See `DB-H7`.)*
- [ ] **SH-P1-04 — Status vocabulary and constraints.** Use one enum-like set across SQL and UI: `trialing`, `active`, `past_due`, `cancelled`, `suspended`. Add DB checks and shared badge components. *(See `PLAT-H11`, `DB-M3`, `PLAT-M22`.)*
- [ ] **SH-P1-05 — Migration apply-log evidence.** Several `20270101*` files are staging-only while docs treat them as pending. Produce an apply log, apply repairs in filename order, and add SQL tests. *(See `DB-H8`.)*
- [ ] **SH-P1-06 — Rate limiting and CSRF.** Add rate limits/lockout on login, verify-email, lead and invite endpoints; add CSRF token/origin validation and security headers. *(See `PLAT-M02`, `PLAT-M16`, `WEB-P1-07`, `WEB-P2-10`, `WEB-P2-06`.)*
- [ ] **SH-P1-07 — Route-level UX boundaries.** Add `loading.tsx`, `error.tsx`, `global-error.tsx`, `not-found.tsx` to both apps; surface DB errors instead of silently showing empty tables. *(See `PLAT-H31`, `PLAT-M18`, `WEB-P2-44`.)*

### SH-P2 — Medium

- [ ] **SH-P2-01 — Tests.** Add Playwright smoke/e2e for login → org create → invite → ticket, and website signup → verify → onboarding → checkout → portal. Add SQL tests for grants, membership sync, subscription uniqueness/period. *(See `PLAT-L06`, `WEB-P2-46`, `DB-H8`.)*
- [ ] **SH-P2-02 — Observability.** Add health checks for Supabase, email and payment provider; add structured logs with message id/template only, no PII. *(See `PLAT-M11`, `DB-L2`.)*
- [ ] **SH-P2-03 — Strict TypeScript.** Enable `"strict": true` in `apps/saas-platform/tsconfig.json` and fix resulting errors. *(See `PLAT-M17`.)*

---

## 5. SaaS platform build backlog

### PLAT-P0 — Critical

- [ ] **PLAT-C01 — Auth/session logout and revocation.** Website `/api/auth/logout` now calls `auth.signOut()` before clearing cookies, and the canonical ERP platform has a service-role session inventory with per-session revoke plus “revoke other sessions”. A dedicated public REST `/api/auth/sessions/revoke` endpoint is still not present.
- [ ] **PLAT-C02 — Invitation accept flow.** Move accept outside `(platform)`, make it public-token based, create/link the user and `platform_users` row, then redirect. Current copy “You now have platform access” is shown after already requiring access.
- [ ] **PLAT-C03 — Authorisation on every route.** All `app/api/platform/**` routes only do `if (!session)`. Add `requirePlatform(['super_admin', ...])` to pages, APIs and actions; remove role-as-display-only.
- [ ] **PLAT-C04 — Audit logging.** Zero `platform_audit_logs` writes in the app. Log every mutation and build `/admin/audit` viewer.
- [ ] **PLAT-C05 — Rotate secrets.** `.env.local` contains service-role key; no workspace `.gitignore`. Rotate, ignore, scan.
- [ ] **PLAT-C06 — Service-role bypass control.** All reads/writes go through `lib/supabase/admin.ts` bypassing RLS with no actor context. Scope service role, propagate actor to audit, document bypass.

### PLAT-P1 — High

- [ ] **PLAT-H01 — Refresh-token rotation.** Cookie `maxAge` is 8h vs ~1h Supabase token; add refresh and expiry warning/re-auth.
- [ ] **PLAT-H02 — Account recovery UI.** Add `/forgot-password`, `/reset-password`, `/change-password` APIs/pages.
- [~] **PLAT-H03 — Enterprise auth.** TOTP MFA enforcement, IP allowlists, session timeouts and an active session inventory with per-session revoke are live in the canonical ERP console. Website recovery codes are wired but must be enabled in Supabase Auth; SSO/SAML/OIDC and SCIM remain open.
- [ ] **PLAT-H04 — Platform staff CRUD.** Add `/admin/staff` with list/add/role change/deactivate/last-active; currently no `platform_users` management on port 3002.
- [ ] **PLAT-H05 — Invitation validation.** Whitelist roles and statuses; current POST accepts arbitrary role and PATCH can set arbitrary `accepted`.
- [ ] **PLAT-H06 — Invite lifecycle.** Add resend/expire/revoke; expired invites currently render `pending` and inflate dashboard KPI.
- [ ] **PLAT-H07 — Dashboard count.** `.limit(10)` mislabels “Total Organisations”. Use `count`.
- [ ] **PLAT-H08 — Pagination and scoped aggregates.** No pagination on org list; unbounded `customers/products/sales/branches` queries; dashboard all-branch scan. Add server-side pagination and scoped aggregates.
- [ ] **PLAT-H09 — Org lifecycle.** Add suspend/cancel/delete/soft-delete with reason/date/event log; currently only free-text status via PATCH.
- [ ] **PLAT-H10 — Org detail depth.** Add impersonation (audited + banner), owner/members, onboarding, settings, activity, usage snapshot tabs.
- [ ] **PLAT-H11 — Plan/status validation.** Validate `plan`/`status`; align `trial` vs ERP `trialing`.
- [ ] **PLAT-H12 — Search/filter validation.** Raw `q` is interpolated into `.or(...)`; add zod/param whitelist and escaping.
- [ ] **PLAT-H13 — Plans console.** Add `/plans` page/API/CRUD/active toggle/order/annual price; none exists today.
- [ ] **PLAT-H14 — Enforce entitlements.** `max_branches/max_customers/features/is_active` are unused; plan dropdown only changes `organizations.plan`. Update subscription atomically and enforce limits.
- [ ] **PLAT-H15 — Unify billing engines.** Replace `subscription_plans` usage with canonical `billing_plans`/`org_subscriptions`.
- [ ] **PLAT-H16 — Billing actions.** `/billing` is read-only; add create/cancel/resume/plan-change/period-change APIs.
- [ ] **PLAT-H17 — Trial management.** Remove hardcoded 14 days on org create; read plan `trial_days`; add trial start/end/extend/convert.
- [ ] **PLAT-H18 — Full billing operations.** Add invoices, payment methods, payments, refunds, dunning, tax/GST, proration, receipts, Razorpay reconciliation.
- [ ] **PLAT-H19 — Usage/quota view.** `subscription_usage`/`subscription_events` are never queried; add usage view and overage alerts.
- [ ] **PLAT-H20 — Correct MRR.** Current MRR uses `organization_subscriptions`/`subscription_plans`, invisible to ERP. Recompute server-side from canonical engine.
- [ ] **PLAT-H21 — Analytics page.** Build `/analytics` with MRR/ARR trend, signups, churn/retention, activation, trial→paid, plan mix, usage and SLA charts.
- [ ] **PLAT-H22 — Real freshness and ranges.** Replace hardcoded “live” labels with freshness timestamp; add date range/refresh/drill-down.
- [ ] **PLAT-H23 — Reconcile trial metrics.** “Active Trials” uses `organizations.status`; “Trials” uses subscription status. Use one reconciled metric.
- [ ] **PLAT-H24 — Support detail and filters.** Add `/support/[id]` + GET API, filters, priority/status/org search, pagination.
- [ ] **PLAT-H25 — Assignment and SLA.** Use `assigned_to`; add SLA clock, due dates, escalation, breach alerts.
- [x] **PLAT-H26 — Bidirectional support.** Tenant replies and internal notes are visible in the platform workspace, with first-response SLAs and queued reply notifications. Attachments, tags, canned responses, CSAT and merge/duplicate remain open.
- [ ] **PLAT-H27 — Audit viewer.** Add filters, export, retention, tamper evidence, legal hold.
- [ ] **PLAT-H28 — Integrations.** Add API keys/service tokens, signed webhooks, signing secrets, delivery logs and retry UI.
- [ ] **PLAT-H29 — Feature flags.** Add global/per-org flags and kill switches with targeting.
- [ ] **PLAT-H30 — API validation.** Add zod schemas for UUIDs, lengths, enums on every API; current APIs only check non-empty strings.
- [ ] **PLAT-H31 — Error surfacing.** Pages destructure `{ data }` and ignore `error`; add error boundaries/toasts.
- [ ] **PLAT-H32 — Route/API parity.** `/`, `/organisations`, `/organisations/[id]`, `/billing`, `/support` have no GET APIs; no DELETE API exists. Add them.
- [ ] **PLAT-H33 — UI/backend honesty.** Fix “Total Organisations”, plan dropdown, MRR source and other labels to match behaviour.

### PLAT-P2 — Medium

- [ ] **PLAT-M01 — Preserve `next` redirect** after login.
- [ ] **PLAT-M02 — Throttle login**, add lockout/CAPTCHA and generic client errors instead of raw `err.message`.
- [ ] **PLAT-M03 — Invitation upsert bug.** Accept route upserts `id: randomUUID()` on conflict, regenerating PK; omit `id` on update.
- [ ] **PLAT-M04 — Invitation copy/redirect.** Correct post-accept message and redirect to `/` or `/login`.
- [ ] **PLAT-M05 — Separation of duties.** Add permission catalog, role matrix and break-glass flow with logging.
- [ ] **PLAT-M06 — Transactional invite email.** Invite row persists when send fails (502); add outbox + resend action.
- [ ] **PLAT-M07 — Add `NEXT_PUBLIC_PLATFORM_URL`** to local/deployment config.
- [x] **PLAT-M08 — Email templates.** Server-rendered templates now cover verification, invites, leads, receipts, trial lifecycle, dunning and support. Usage summaries remain open.
- [ ] **PLAT-M09 — In-app notifications.** Add bell/preferences/read state, delivery status, retries, idempotency, fetch timeout.
- [ ] **PLAT-M10 — Platform settings.** Use unused `platform_settings` for support hours/SLA defaults/default plan/trial days/branding/entitlement mode; add `/settings`.
- [ ] **PLAT-M11 — Health widget.** Show Supabase/email/Razorpay status on `/integrations`.
- [ ] **PLAT-M12 — Support correctness.** Decouple status from reply body; standalone status PATCH; internal-note toggle; priority enum; stop default `open` from reopening tickets.
- [ ] **PLAT-M13 — Ticket form.** Add body/priority/created-by display; current form only org + subject.
- [ ] **PLAT-M14 — Support queues.** Add unassigned/overdue views and error states.
- [ ] **PLAT-M15 — Compliance tooling.** Failed-auth logs, consent controls, data-subject export/delete.
- [ ] **PLAT-M16 — CSRF/security headers.** Add origin checks and headers in active `next.config`.
- [ ] **PLAT-M17 — Strict TypeScript.** Enable strict and fix errors.
- [ ] **PLAT-M18 — Route boundaries.** Add `loading.tsx`, `error.tsx`, `global-error.tsx`, `not-found.tsx`.
- [ ] **PLAT-M19 — Responsive layout.** Fixed `w-64` sidebar/`ml-64` content; add collapsible mobile nav and responsive tables.
- [ ] **PLAT-M20 — Navigation state.** Active nav currently always dashboard; add `usePathname` state and breadcrumbs.
- [ ] **PLAT-M21 — Accessibility.** Label search/filter inputs, add ARIA/focus states, replace emoji icons with `lucide-react`.
- [ ] **PLAT-M22 — Formatting.** Shared status badges and locale-aware dates instead of raw strings and hardcoded `en-IN`.
- [ ] **PLAT-M23 — Feedback primitives.** Toasts, optimistic updates, confirm dialogs for Revoke/Save, unsaved-change guards.
- [ ] **PLAT-M24 — Billing UX.** Filters/sort/pagination; handle `past_due` and yearly; add ARR/currency.
- [ ] **PLAT-M25 — Plan comparison.** Add feature matrix, plan existence validation, pricing controls.
- [ ] **PLAT-M26 — Org list UX.** Labels, clear-filters action, sortable headers.
- [ ] **PLAT-M27 — Staff copy.** Clarify “Staff Invitations” means platform operators, not ERP staff.
- [ ] **PLAT-M28 — Admin bootstrap copy.** “Contact your platform administrator” has no request flow/default admin; add bootstrap or correct copy.
- [ ] **PLAT-M29 — Invite actions.** Add copy-link/resend; “Revoke” is the only action.
- [ ] **PLAT-M30 — Reply/status separation.** “Send reply” silently changes status; make status explicit.

### PLAT-P3 — Low

- [ ] **PLAT-L01 — Middleware.** Add `middleware.ts` for edge route gating; manifest is currently empty.
- [ ] **PLAT-L02 — Consolidate API tree.** Login is under `(platform)/api/auth/login`, logout under `api/auth/logout`.
- [ ] **PLAT-L03 — Plan display names.** Replace raw `starter/growth/enterprise` slugs with names.
- [ ] **PLAT-L04 — Protect email `/messages`.** Endpoint is unauthenticated and in-memory.
- [ ] **PLAT-L05 — Header semantics.** Rename “Orders”, “Actions”, “Billing”, “Manage” to match actual behaviour.
- [ ] **PLAT-L06 — Tests.** Add Playwright smoke tests for login → org → invite → ticket.

---

## 6. SaaS website build backlog

### WEB-P0 — Critical

- [x] **WEB-P0-01 — Canonical checkout billing.** Checkout, confirmation and webhook settlement all write `org_subscriptions`/`billing_plans`; the old `subscription_plans` path is unused.
- [x] **WEB-P0-02 — Refresh-token session.** `middleware.ts` verifies the session and rotates Supabase tokens before every page/API request, writing new httpOnly cookies and forwarding them to the current request. `lib/auth.ts` verifies via `setSession()` so an expired access token is refreshed even outside middleware. Verified with a deliberately expired access token plus a valid refresh token: `/onboarding` returned `200` and both cookies were rotated.
- [x] **WEB-P0-03 — Correct yearly term.** `settle_subscription_payment()` extends by the plan's `month`/`year` interval; plan-change settlement replaces the term instead of extending the old one.
- [x] **WEB-P0-04 — Webhook + idempotency.** Signed `payment.captured`/`order.paid`/`payment.failed` webhook with replay ledger, server-side payment fetch, checkout signature and expiry, plus canonical settlement.
- [~] **WEB-P0-05 — Real recurring payment object.** Razorpay customers, vaulted tokens/mandates and scheduled recurring debits are implemented behind `RAZORPAY_RECURRING_ENABLED`; the saved-method UI is live. Test-mode mandate registration and renewal debit still need keys/webhook configuration.
- [x] **WEB-P0-06 — Invoices and tax.** GST-inclusive split, GSTIN capture, `subscription_invoices` rows and downloadable PDF invoices are live.
- [x] **WEB-P0-07 — Subscription lifecycle.** Dunning, grace/suspension/reactivation, credit notes/refunds, payment-failed notices and retry counting are live via webhooks and `/api/cron/lifecycle`.
- [~] **WEB-P0-08 — Self-serve lifecycle.** Cancellation/reactivation, prorated plan changes, coupons, trial expiry and saved payment methods are live through the canonical billing tables. Trials-at-checkout remain open.
- [x] **WEB-P0-09 — Payment provider decision.** Standardised on Razorpay with server-side signature verification; Stripe is intentionally not part of the current build.

### WEB-P1 — High

- [x] **WEB-P1-01 — Active Next config.** Security headers live in the single active `next.config.js`; the duplicate config was removed.
- [x] **WEB-P1-02 — Fix open redirect.** `next` is restricted to internal paths.
- [x] **WEB-P1-03 — Fix Origin trust.** Verification links use `NEXT_PUBLIC_WEBSITE_URL`; caller `Origin` is ignored.
- [ ] **WEB-P1-04 — Verification UX.** Signup redirects to `/auth/verify-email?email=…` with no token, guaranteeing an error. Show “check inbox” + resend flow.
- [x] **WEB-P1-05 — Account recovery.** Forgot/reset/change password are live; reset mail uses the durable outbox. Email-change remains open.
- [~] **WEB-P1-06 — OAuth/MFA.** Google OAuth wiring, TOTP enroll/challenge/disable, login-time AAL enforcement and native recovery-code UI are live. Enabling the Google provider and recovery codes in Supabase Auth remains a config step.
- [ ] **WEB-P1-07 — Rate limits.** Throttle login and verify-email; add lockout.
- [x] **WEB-P1-08 — Real email delivery.** Email now goes through a durable outbox with idempotency, retries, rendered templates and a Resend adapter; auth/lead/billing/support callers enqueue instead of fire-and-forget.
- [x] **WEB-P1-09 — One price source.** Pricing, subscribe and checkout all use the `billing_plans` catalogue and `public_plans()`.
- [x] **WEB-P1-10 — Consistent CTAs.** Public pricing and subscribe CTAs are DB-driven and point into the same checkout flow.
- [x] **WEB-P1-11 — Marketing structure.** Product, solutions, about, FAQ, security, integrations and “why us” pages are live.
- [x] **WEB-P1-12 — Auth-aware navigation.** The signed-in header/footer show Dashboard, Finish setup, Billing, Support and Sign out.
- [~] **WEB-P1-13 — Content/resources.** Help centre, status page, demo and legal pages are live; blog, case studies and community content remain open.
- [ ] **WEB-P1-14 — Legal/consent.** Add privacy, terms, refund/cancellation, DPA, cookie consent, GDPR and terms acceptance gates.
- [x] **WEB-P1-15 — SEO layer.** Per-page metadata, OG/Twitter, canonical, robots, sitemap, JSON-LD, favicon.
- [ ] **WEB-P1-16 — Portal/ERP handoff.** `dashboard/page.tsx` uses empty ERP_URL; `poweros_site_session` vs `sb-*-auth-token` split. Add signed SSO handoff and env config.
- [x] **WEB-P1-17 — Customer portal.** Dashboard, org switcher, usage, subscription, invoices, PDFs, saved payment methods, plan change and support UI are live.
- [x] **WEB-P1-18 — Onboarding team step.** Staff invites are now real: an org-scoped service-role RPC sends an email and the invited user's signup joins the same organisation. The ERP `invite_staff()` path was not reused because the website has no tenant JWT claim.
- [x] **WEB-P1-19 — Onboarding catalogue.** Step 5 now offers a user-triggered, idempotent starter catalogue import (8 products). Nothing is inserted by migration or without the customer's action.
- [ ] **WEB-P1-20 — Docs truth.** `CHANGELOG.md` claims fixes absent from code; reconcile docs/code.
- [ ] **WEB-P1-21 — Health truth.** `api/health` probes `billing_plans`, not checkout catalogue; probe actual engine.

### WEB-P2 — Medium

- [ ] **WEB-P2-01 — Lead form a11y.** Placeholders only; add labels, autocomplete, aria.
- [x] **WEB-P2-02 — Lead follow-up.** `/api/lead` now queues a customer acknowledgement with an SLA response window and an optional sales notification, both idempotent.
- [ ] **WEB-P2-03 — CRM handoff.** Add webhook/SLA/status feedback instead of manual platform conversion.
- [ ] **WEB-P2-04 — Duplicate lead UX.** `23505` treated as success silently; tell user an open request exists.
- [ ] **WEB-P2-05 — Lead validation.** `plan_code` free text/client-truncated; validate against DB catalogue.
- [ ] **WEB-P2-06 — Lead rate limiting.** `x-forwarded-for` spoofable; use trusted proxy IP/other signals.
- [x] **WEB-P2-07 — Email templates.** Server-rendered, allow-listed templates are live for verification, leads, receipts, trial lifecycle, dunning, invites and support.
- [x] **WEB-P2-08 — Env docs.** `.env.example` documents email service, Razorpay, webhook, recurring and cron settings.
- [ ] **WEB-P2-09 — Single verification path.** `generateLink` after `signUp` may invalidate/duplicate; fallback `verifyOtp` mismatches hashed token.
- [ ] **WEB-P2-10 — CSRF protection.** State-changing APIs lack CSRF tokens.
- [ ] **WEB-P2-11 — Server logout.** Cookie-only logout leaves token valid; call `auth.signOut`.
- [ ] **WEB-P2-12 — Error mapping.** Raw Supabase messages surfaced verbatim; map to friendly codes.
- [ ] **WEB-P2-13 — Pricing matrix.** Add comparison table/feature drill-down.
- [ ] **WEB-P2-14 — Currency formatting.** `en-IN` forced and minor units divided by 100 for all currencies; make locale/currency aware.
- [x] **WEB-P2-15 — Inactive plans.** Checkout selects only active, public `billing_plans` rows.
- [ ] **WEB-P2-16 — Currency/region/TIN.** Add currency selector, regional pricing and tax ID capture.
- [ ] **WEB-P2-17 — One funnel.** Header “Get started” → `/contact`, homepage CTAs → `/auth/signup`; unify primary funnel.
- [ ] **WEB-P2-18 — Real contact page.** Add phone/email/address/hours/map/sales info.
- [ ] **WEB-P2-19 — Footer.** Copyright-only; add product/resources/legal/support links.
- [x] **WEB-P2-20 — Delete `_legacy`.** The orphan stale homepage was removed.
- [x] **WEB-P2-21 — Proof.** The unverified “hundreds of opticians” claim was removed.
- [ ] **WEB-P2-22 — Onboarding persistence.** `gstApplicable`, `storeName`, `storeTagline`, `enableWebsite` discarded by `api/onboarding`; persist or remove.
- [ ] **WEB-P2-23 — Per-step validation.** Currently all validation at final submit.
- [ ] **WEB-P2-24 — Draft/resume.** Add autosave, draft, resume and skip.
- [ ] **WEB-P2-25 — Branch alignment.** Provisioning creates `HQ`, wizard defaults `MAIN`; align first branch.
- [ ] **WEB-P2-26 — Settings-linked currency.** Currency pinned INR/USD/EUR; use ERP settings definitions.
- [ ] **WEB-P2-27 — GST validation.** Add GSTIN format/address/state validation.
- [ ] **WEB-P2-28 — Onboarding re-run.** No redirect when complete; rerun resets `onboarding_completed_at`; gate or add edit mode.
- [x] **WEB-P2-29 — Org switcher.** `poweros_site_org` cookie plus `POST /api/auth/switch-org`; member management remains a separate gap.
- [~] **WEB-P2-30 — Usage metrics.** `/billing` shows usage vs plan limits; branch/date scoping and refresh cadence remain open.
- [x] **WEB-P2-31 — Portal support.** `/support` with ticket create, reply and status actions, scoped to the active organisation.
- [x] **WEB-P2-32 — Signature expiry.** `checkout_expires_at` gives each checkout signature a 15-minute lifetime, enforced on confirm.
- [ ] **WEB-P2-33 — Razorpay script hardening.** Add SRI/CSP.
- [ ] **WEB-P2-34 — Analytics/experimentation.** No tracking/funnels/A/B/conversion events; `subscription_events` unused. Add event taxonomy and dashboards.
- [ ] **WEB-P2-35 — CMS content.** `site_pages`/Website Controller content unused; consume CMS.
- [ ] **WEB-P2-36 — Assets.** Add `public/` images/PDFs/icons/OG images.
- [x] **WEB-P2-37 — Structured data.** Organization, SoftwareApplication and FAQPage JSON-LD are live; Product/BreadcrumbList remain optional enhancements.
- [ ] **WEB-P2-38 — Disclosures.** Add auto-renew/tax disclosures and footer legal links.
- [ ] **WEB-P2-39 — Accessibility.** Add global focus-visible, skip link, aria-live.
- [ ] **WEB-P2-40 — Contrast.** Gold/white buttons fail WCAG; use accessible palette.
- [ ] **WEB-P2-41 — Config duplicates.** Consolidate duplicate Next/Tailwind/PostCSS configs.
- [ ] **WEB-P2-42 — Radius token.** `tailwind.config.js` uses undefined `--radius`; define or remove override.
- [ ] **WEB-P2-43 — Shared components.** `components/` is empty; use shared UI library.
- [ ] **WEB-P2-44 — UX boundaries.** Add loading/error/not-found routes.
- [ ] **WEB-P2-45 — Performance.** Homepage client-only; add server islands, `next/image`, font strategy, prefetch tuning, responsive QA.
- [ ] **WEB-P2-46 — Tests.** Add app-level Playwright/e2e tests.
- [ ] **WEB-P2-47 — Secrets.** `.env.local` contains service-role key and live-mode Razorpay keys; use sandbox keys and secret manager.

### WEB-P3 — Low

- [ ] **WEB-P3-01 — Pricing CTA.** Homepage “View Pricing” → `/auth/signup`; link to `/pricing`.
- [ ] **WEB-P3-02 — Pricing freshness.** Replace 300s ISR with on-demand revalidation.
- [ ] **WEB-P3-03 — Step labels.** 10px truncated labels in onboarding; make responsive/readable.
- [ ] **WEB-P3-04 — Plan names.** “Continue with starter” exposes slug; show plan name.
- [ ] **WEB-P3-05 — Skip for Now.** Bypasses checkout but keeps hardcoded plans; remove or align.
- [ ] **WEB-P3-06 — Confirmation banner.** Restore `?subscribed=1` success state.
- [ ] **WEB-P3-07 — i18n SEO.** Add hreflang/alternate locales if multi-region.
- [ ] **WEB-P3-08 — Hardcoded values.** Fallback origin, product name, 14-day trial, “hundreds” claim; derive from config/DB.

---

## 7. Supabase / schema / services backlog

### DB-P0 — Critical

- [x] **DB-C1 — Grants hardening.** The complete 13-signature allowlist is applied on live, verified with `has_function_privilege()` for `anon`, `authenticated` and `service_role`, and asserted inside the migration plus `supabase/tests/rls_audit.sql`. New privileged functions from later migrations also revoke tenant grants. Details in `SH-P0-07`.
- [ ] **DB-C2 — Platform authz/invitations.** `lib/auth.ts` and invitation APIs only require an active session and accept arbitrary roles; `platform_users.role` vs `platform_role` split; `is_platform_admin()` includes `read_only`. Require `platform_role = 'super_admin'` for writes, add `platform_invitations_role_chk`, `platform_invitations_status_chk`, `platform_users_role_match_chk`, canonicalise `platform_role`, narrow `saas_leads_platform_update`, and write invite/accept audit rows.
- [ ] **DB-C3 — Checkout schema/billing.** Website uses legacy tables; ERP uses canonical tables with `settle_subscription_payment()`. Move website to canonical API, or add status/period/amount/currency/billing_subscription_id columns, one-active/open constraints, period-correct confirmation, invalidation of old pending rows, and activate org only after settlement.
- [x] **DB-C4 — Email service auth.** Token auth is required unless `EMAIL_ALLOW_UNAUTH=1`; message inspection requires `EMAIL_ALLOW_MESSAGE_INSPECT=1`; messages are persisted in `email_outbox` and logs are redacted to id/template/transport. TLS/proxy binding remains a deployment concern.

### DB-P1 — High

- [ ] **DB-H1 — Website SaaS RLS/grants.** `20261127000000_platform_live_alignment.sql` creates `organization_members`, `platform_invitations`, `subscription_plans`, `organization_subscriptions`, `email_verifications`, `support_ticket_messages` with RLS but no applied policies/grants; legacy `platform/0001_platform_schema.sql` policies are excluded. Add explicit grants/policies for active plans, member self-read, org subscription member read, platform invitation admin access; keep verification/message tables service-only until scoped.
- [x] **DB-H2 — Membership sync.** Bidirectional triggers plus the idempotent `reconcile_identity_memberships()` backfill are live; no tenant seed data was inserted. Details and live verification are in `SH-P0-08`.
- [ ] **DB-H3 — Plan catalogue drift.** Make `billing_plans` canonical; make `subscription_plans` a view/sync; map website plan ids to `billing_plans.code`; store canonical plan id on subscriptions; add one-price-per-code tests.
- [ ] **DB-H4 — Platform audit blind spot.** Add shared audit helper and writes for invite create/accept, `platform_user.accept_invitation`, org provision, lead status, support ticket/message writes — no tokens stored.
- [x] **DB-H5 — Transactional emails.** `email_outbox` plus idempotent dispatch and templates are live for verification, invites, leads, receipts, trial expiry, dunning and support. Owner/staff onboarding emails, payment-failed and password-reset templates, and bounce suppression remain open.
- [x] **DB-H6 — Email service production readiness.** Persisted worker with statuses/attempts/provider id/unique idempotency key, stale-lock reclaim, retries, console/webhook/Resend adapters, allowlisted server-rendered templates and signed bounce/complaint/unsubscribe suppression are live.
- [ ] **DB-H7 — Auth email config.** Choose one confirmation policy, add 3002/3003 redirects, configure SMTP before raising email rate limit, enable custom access-token hook only after role canonicalisation.
- [ ] **DB-H8 — Migration state/tests.** Produce apply-log evidence, apply `20270101*` repairs in filename order, add SQL tests for grants, platform escalation, website subscription uniqueness/period, membership sync, support messages, verification TTL/one-time, and integration tests asserting email enqueued once.

### DB-P2 — Medium

- [x] **DB-M1 — Lead capture path.** The service-route option is implemented: validated/rate-limited insert plus idempotent lead-confirmation and sales emails. Open-email uniqueness is already enforced by `saas_leads_open_email`.
- [ ] **DB-M2 — Support messages.** Add tenant select/insert policies excluding `is_internal`, author binding to `auth.uid()`, platform admin select/all policy, and new ticket/message email notification.
- [ ] **DB-M3 — Website constraints.** Add role/status checks, `organization_subscriptions_period_chk`, `ux_platform_invitations_open_email`, one-active/open indexes; validate/backfill dirty rows before enforcing.
- [ ] **DB-M4 — Verification enforcement.** Add service-only `consume_email_verification(text)` atomic claim or remove table if custom verification is dropped.
- [x] **DB-M5 — Lifecycle scheduler.** `pg_cron` is absent, so `.github/workflows/lifecycle-sweep.yml` and `pnpm lifecycle:sweep` call the protected external endpoint hourly/manually. Repository variable/secret configuration is still required.

### DB-P3 — Low

- [ ] **DB-L1 — Platform table grants.** `08_config_subscription_saas.sql` grants `platform_users` insert/update and `platform_audit_logs` insert to `authenticated` while only SELECT policies exist. Revoke authenticated writes; grant service-role writes only.
- [x] **DB-L2 — Email PII logs.** Email logs contain only message id, template and transport; recipient, subject, body and context stay in the persisted outbox.

---

## 8. Recommended build sequence

### Phase 0 — Stop the bleeding (before any new feature)

**Goal:** security and correctness.  
**Items:** `SH-P0-*`, `PLAT-P0-*`, `WEB-P0-01`–`WEB-P0-09`, `DB-P0-*`.

**Exit criteria:**

- Service-role key rotated and ignored.
- Every platform mutation requires an explicit role and writes an audit row.
- New platform admin can accept an invitation without already being logged in.
- Website checkout writes canonical billing tables; yearly term is correct; webhook + idempotency verified.
- `SECURITY DEFINER` grant allowlist applied and asserted.
- Email service requires auth and no longer exposes `/messages` in production.

### Phase 1 — One identity, one billing engine, one membership model

**Goal:** remove cross-app drift.  
**Items:** `SH-P1-*`, `PLAT-H01`–`PLAT-H05`, `PLAT-H13`–`PLAT-H20`, `WEB-P1-01`–`WEB-P1-10`, `WEB-P1-16`, `DB-H1`–`DB-H8`.

**Exit criteria:**

- SSO/MFA or at minimum refresh-token sessions + reset flows in both apps.
- `billing_plans`/`org_subscriptions` is the only plan/subscription source.
- All provisioning paths produce both `profiles` and `organization_members`.
- Portal links to ERP work with a signed handoff.
- Email provider/outbox live; all templates rendered.

### Phase 2 — Real platform control plane

**Goal:** operators can actually run the SaaS.  
**Items:** `PLAT-H06`–`PLAT-H12`, `PLAT-H21`–`PLAT-H33`, `PLAT-P2-*`.

**Exit criteria:**

- Org lifecycle, impersonation, plans, billing actions, analytics, support and integrations all have APIs + UI.
- Analytics numbers reconcile with canonical billing tables.
- Support has detail view, SLA and replies.
- Platform staff CRUD and permissions are usable.

### Phase 3 — Real selling website and customer portal

**Goal:** convert visitors without sales intervention.  
**Items:** `WEB-P1-11`–`WEB-P1-15`, `WEB-P1-17`–`WEB-P1-21`, `WEB-P2-*`, `WEB-P3-*`.

**Exit criteria:**

- Full marketing site, pricing, FAQ, proof, docs, legal and SEO.
- Working signup → verify → onboarding → checkout → receipt → portal funnel.
- Portal exposes account, org, members, subscription, invoices, usage and support.
- Analytics events and funnels measurable.

### Phase 4 — Compliance, scale and polish

**Goal:** enterprise-ready.  
**Items:** `PLAT-H03`, `PLAT-M05`, `PLAT-M15`, `PLAT-M19`–`PLAT-M23`, `WEB-P1-06`, `WEB-P2-34`–`WEB-P2-45`, `SH-P2-*`, `DB-M*`, `DB-L*`.

**Exit criteria:**

- SSO/SCIM, audit export, privacy tooling, responsive/accessibility pass, tests green, health/observability in place.

---

## 9. One-line definition of done

A build item is done only when it has:

1. A server-enforced backend path (API/RPC/DB constraint), not just UI.
2. An active route/UI wired to that backend.
3. An audit/email/analytics event where the capability implies one.
4. Loading/error/empty states.
5. At least one smoke test or SQL assertion.
6. Documentation updated (`docs/API.md`, `docs/FIRST_ACCESS_HANDBOOK.md`, or this file).

---

## 10. Runtime note

During this analysis the `3000` dev process exited on a stale Tailwind `gold-700` compile error and a stale wrapper process survived on port `3000`, serving `404` for `_next/static/*`. The current `packages/ui/tailwind-preset.cjs` and `apps/web/tailwind.config.ts` do define the token. The stale processes were cleared and the web app now runs as a detached Next process (`pnpm exec next dev -p 3000` from `apps/web`) instead of the custom `scripts/dev-server.mjs` wrapper; `http://localhost:3000` and its `_next/static/*` assets were verified as `200`. Use the detached Next CLI form if the wrapper dies again. ERP showed the same transient pattern and is serving `200`. No source edit was required for those transient errors.
