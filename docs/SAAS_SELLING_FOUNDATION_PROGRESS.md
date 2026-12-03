# SaaS selling foundation — implementation progress

**Date:** 2026-11-29  
**Scope:** first build-order block for `apps/saas-website` (W1, W2, W3, W4 partial, W5, W8), the platform-console block (P1, P3, P9), and the website-completion block (W4 lifecycle, W6/W7/W11/W13) from `docs/SAAS_PLATFORM_AND_WEBSITE_GAP_ANALYSIS.md`.

## What is implemented

### Database

Migration `supabase/migrations/20270201000000_saas_selling_foundation.sql` was applied to the live project. It:

- activates the public `starter`, `growth` and `enterprise` plans;
- adds matching annual rows (`starter_yearly`, `growth_yearly`, `enterprise_yearly`) and a `plan_group` column;
- adds `checkout_signature`, `checkout_expires_at`, `billing_name` and `billing_gstin` to `subscription_invoices`;
- adds `failed_payment_count`, `last_payment_failed_at` and `dunning_stage` to `org_subscriptions`;
- extends `public_plans()` with `plan_group` so the pricing page can render monthly/annual cards;
- adds privileged `mark_subscription_payment_failed()` and `set_subscription_renewal()` helpers (service-role only).

No tenant seed data was inserted. Plan rows are catalogue data required by the product.

### SaaS website (`3003`)

| Area | Files | Result |
|---|---|---|
| Checkout | `app/(website)/api/subscribe/route.ts`, `confirm/route.ts`, `webhook/route.ts`, `subscribe/*` | DB-driven plan selection, monthly/annual toggle, GST-inclusive split, Razorpay order + signature verification, webhook with replay ledger, canonical settlement |
| Customer portal | `app/(website)/billing/page.tsx`, `billing-actions.tsx`, `api/billing/*`, `lib/pdf.ts` | Plan status, renewal cancel/resume, usage vs limits, invoice list, downloadable PDF invoice |
| Auth recovery | `api/auth/forgot-password`, `reset-password`, `change-password`, `auth/*` pages | Password reset email, reset form, authenticated change-password form |
| 2FA | `api/auth/mfa/*`, `account/security/*` | TOTP enroll → QR/secret → challenge → verify → disable, plus factor listing |
| Google login | `api/auth/oauth`, `api/auth/callback`, updated login page | OAuth redirect + session cookie exchange; requires Supabase Google provider to be enabled |
| Sessions | `lib/auth.ts`, `lib/session.ts`, login/verify-email/logout routes | Access + refresh cookies with a 1-hour access lifetime, httpOnly/samesite, safe redirect validation |
| Legal | `app/legal/*`, `components/legal-page.tsx`, `components/cookie-consent.tsx`, updated `app/layout.tsx` | Terms, Privacy, Refund/Cancellation, DPA, cookie banner, footer links |
| Pricing | `app/pricing/page.tsx` | Monthly/annual toggle, plan comparison, FAQ, GST note |
| Dashboard | `app/(website)/dashboard/page.tsx` | Trial banner and links to the new billing portal |

## Configuration still required

1. **Razorpay webhook secret.** Add the secret from Razorpay Dashboard → Webhooks to `apps/saas-website/.env.local`:
   ```env
   RAZORPAY_WEBHOOK_SECRET=<your webhook secret>
   ```
   Point the webhook at `https://<your-domain>/api/subscribe/webhook` and subscribe to `payment.captured`, `payment.failed` and `order.paid`. Without the secret the webhook returns `503` and only the browser callback settles payments.
2. **Use Razorpay test keys for QA.** The current local env contains live-mode credentials. Switch `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` to test-mode values before running any payment test. Do not commit these values.
3. **Google provider.** Enable Google in Supabase Auth → Providers, add the website callback URL, and set the site URL to the configured `NEXT_PUBLIC_WEBSITE_URL`. Until then the Google button returns a friendly “not enabled” error.
4. **Email service.** The webhook posts internal payment notifications to `EMAIL_SERVICE_URL`; `.env.local` already points at `http://localhost:4000`. Add templates for `payment_receipt_internal`, trial-ending and payment-failed before production.

## Verification already run

- `pnpm exec tsc --noEmit` in `apps/saas-website` — clean.
- `pnpm build` in `apps/saas-website` — clean, 35 routes generated.
- Live HTTP checks on `http://localhost:3003`:
  - `/`, `/pricing`, `/legal/terms`, `/legal/privacy`, `/legal/refund`, `/legal/dpa`, `/auth/login`, `/auth/forgot-password`, `/auth/reset-password` → `200`;
  - `/billing`, `/subscribe` → `307` redirect to login when unauthenticated, as expected.
- `/pricing` HTML contains the activated plans, yearly toggle, FAQ and GST note.
- Live database verified: 7 catalogue rows (6 public + hidden legacy), `public_plans()` exposes `plan_group`, and the new invoice/subscription columns exist.

## Still open from the original list

- **W1/W2:** Razorpay test-mode end-to-end run, refund/credit-note flow, payment-method vaulting, coupons, proration.
- **W3:** SSO/SAML and SCIM remain open. Recovery-code UI is wired but must be enabled in the live Supabase Auth project.
- **P3:** the lifecycle actions are built; an external scheduler is now provided by `.github/workflows/lifecycle-sweep.yml` (hourly) and `pnpm lifecycle:sweep` (manual), but GitHub variable/secret configuration is still required.
- **W9:** sitemap, robots, generated OG image/favicon, Organization/SoftwareApplication/FAQPage JSON-LD and optional Plausible analytics are now live; A/B testing and conversion-event taxonomy remain open.
- **W10/W12/W14/W15:** CRM lead pipeline + first-response SLA, support ticket workspace, and onboarding team invites/catalogue import are now built; full i18n/a11y and responsive visual QA remain open.
- **SH-P0:** durable email outbox, retry/adapters and bounce/complaint/unsubscribe suppression are now built; a unified session model and canonical URL config remain open.

## Second block — platform console (P1 + P3 + P9)

### P1 — one console

- `apps/saas-platform` is now a retiring redirector. `next.config.js` forwards every legacy route to the canonical ERP console:
  - `/` → `http://localhost:3001/platform`
  - `/login` → `/login?next=/platform`
  - `/organisations[/:id]` → `/platform/companies[/:id]`
  - `/billing`, `/support`, `/admin/invitations` → their `/platform/*` equivalents
- `NEXT_PUBLIC_ERP_URL` was added to `apps/saas-platform/.env.local` and `.env.example`.
- The ERP `/platform` layout now labels itself “Canonical” and filters navigation by the caller's `platform_users.platform_role`.

### P3 — dunning UI and recovery actions

Migration `supabase/migrations/20270201010000_platform_dunning_rbac.sql` was applied. It adds `dunning_next_attempt_at`, `dunning_reminders_sent`, `dunning_last_reminder_at` and `suspended_at` to `org_subscriptions`, plus the service-role-only `process_expired_dunning()` function that suspends `past_due` subscriptions whose grace window expired and writes a `subscription_events` row for each.

New ERP console route `/platform/dunning` provides:

- counts for past due, expired grace, reminders and suspended subscriptions;
- per-company status, failed-payment count, grace end, reminder count and next attempt;
- **Run sweep** (idempotent grace-window suspension);
- **Remind** (sends through `EMAIL_SERVICE_URL` and records the reminder);
- **Suspend** / **Reactivate** with subscription events and platform audit entries;
- **Credit note / refund** against an issued or overdue invoice.

### P9 — platform staff RBAC hardening

- Platform roles now include `super_admin`, `support`, `finance`, `billing`, `engineer` and `read_only`. Plan/billing actions are available to `finance`; security and maintenance navigation is available to `engineer`.
- `platform_users` gains `mfa_required`, `ip_allowlist` and `session_timeout_minutes`.
- `getPlatformUser()` enforces the IP allowlist on every platform page.
- The platform layout warns when MFA is required but no verified TOTP factor exists on the linked Supabase Auth user.
- `/platform/admin` can set roles, MFA requirement, IP allowlist and session timeout, and can revoke all other Supabase Auth sessions for the current administrator.
- ERP settings control-plane gaps that blocked a clean type-check were completed: `isSecretSettingKey()`, `redactSettingValue()`, `exportSettings()`, `diffSettings()`, `importSettings()`, `approveSettingChange()` and `rejectSettingChange()`.

### Verification for this block

- `pnpm exec tsc --noEmit` and `pnpm build` clean in both `apps/erp` and `apps/saas-platform`.
- Live redirects on `3002`: `/` → `3001/platform`, `/login` → `3001/login?next=/platform`, `/organisations` → `3001/platform/companies`, `/billing` → `3001/platform/billing`, `/support` → `3001/platform/support`, `/admin/invitations` → `3001/platform/admin`.
- Live ERP routes `/platform`, `/platform/dunning`, `/platform/admin` and `/platform/security` return `307` to `/login` for unauthenticated requests (no 500s).
- Live DB verified: dunning/RBAC columns exist and `public.process_expired_dunning()` is installed with `SECURITY DEFINER` and service-role-only execution.

## Third block — website completion (W4 lifecycle + W6/W7/W11/W13)

### W4 — trial lifecycle and read-only expiry

Migration `supabase/migrations/20270201020000_website_gaps_lifecycle.sql` was applied. It adds `trial_reminder_sent_at` and `trial_expired_notice_sent_at` to `org_subscriptions`, installs the service-role-only `expire_trials()` function (writes `subscription.trial_expired` events), and switches `platform_settings.entitlement_enforcement` from `log` to `enforce`. Expired or suspended subscriptions are now genuinely read-only in the ERP entitlement guard while billing and exports remain available.

New `POST /api/cron/lifecycle` (bearer token from `CRON_SECRET`) runs one idempotent sweep that:

- expires ended trials;
- auto-suspends payment-failed subscriptions past their grace window;
- emails billing contacts at T-3 days and on expiry through `EMAIL_SERVICE_URL`;
- records each email and lifecycle decision in `subscription_events`.

`apps/saas-website/.env.example` documents `CRON_SECRET` and optional `SALES_NOTIFICATION_EMAIL`.

### W6/W7 — marketing structure and demo scheduler

Added shared `components/marketing-shell.tsx` and `components/site-footer.tsx`, plus pages for `/product`, `/solutions`, `/why-us`, `/about`, `/security`, `/integrations`, `/faq` and `/demo`. The demo form posts into the existing `saas_leads` table via `/api/lead`, includes accessible labels/autocomplete and a honeypot, and optionally emails sales. Homepage CTAs now point to `/pricing` and `/demo`, and the unverified “hundreds of opticians” claim was removed.

### W11 — help centre and live status

Added `/help` with searchable FAQ (`components/faq-list.tsx`), guides, support paths and `/status`. `lib/status.ts` powers both `/status` and `GET /api/status` with live database, Supabase Auth and email-service checks. The stale `app/_legacy` homepage was deleted.

### W13 — richer customer portal

`/dashboard` now shows read-only/dunning/trial banners, four activity stats, a setup checklist, recent invoices, usage, team size, subscription details and quick actions into billing, ERP, help and demo. The root layout is auth-aware: signed-in users see Dashboard/Finish setup, Billing and Sign out; visitors see Sign in/Get started. A skip link and full resource/legal footer were added.

### Config and security hardening

- Consolidated the duplicate Next configs: security headers now live in the active `next.config.js`; `next.config.mjs` was removed.
- Security headers were verified live (`nosniff`, `DENY`, referrer policy, HSTS, permissions policy) and `X-Powered-By` is absent.
- `/api/auth/login` and `/api/auth/signup` were already using an internal-path-only `next` allow-list and configured `NEXT_PUBLIC_WEBSITE_URL`; no caller `Origin` is trusted for verification links.

### Verification for this block

- `pnpm exec tsc --noEmit` and `pnpm build` clean in `apps/saas-website` (45 routes).
- Live routes on `3003`: `/`, `/product`, `/solutions`, `/why-us`, `/about`, `/security`, `/integrations`, `/faq`, `/help`, `/status`, `/demo`, `/contact`, `/pricing`, `/api/status`, `/api/health` all return `200`.
- `POST /api/cron/lifecycle` returns `401` without the bearer token; with the configured token it returned `{"ok":true,"expired":0,"dunningSuspended":0,"remindersSent":0,"expiredNoticesSent":0,"skipped":0}`.
- `GET /api/status` reported all three checks operational; no seed data was inserted.

## Helper scripts added

- `scripts/apply-one-migration.mjs <file.sql>` — applies one migration in a transaction without touching seeds.
- `scripts/db-query.mjs "<sql>"` — reads `DATABASE_URL` from the environment and prints rows as JSON.
- `scripts/run-lifecycle.mjs` — reads `apps/saas-website/.env.local`, calls `POST /api/cron/lifecycle` and prints the sweep result; exposed as `pnpm lifecycle:sweep`.

## Fourth block — portal operations, org switching and SEO (W9 + W13 completion)

### Scheduling (P3 closure)

- `.github/workflows/lifecycle-sweep.yml` calls the protected lifecycle endpoint hourly (`17 * * * *`) and supports `workflow_dispatch`.
- It uses repository variable `POWEROS_WEBSITE_URL` and repository secret `POWEROS_CRON_SECRET`; if either is missing it logs a warning and skips.
- `pnpm lifecycle:sweep` runs the identical call locally and was verified against `http://localhost:3003`.

### Support tickets (WEB-P2-31)

- `app/(website)/support/page.tsx` and `components/support-panel.tsx` provide a customer-facing ticket list, create form, conversation view, reply form and status selector.
- `app/(website)/api/support/tickets/route.ts`, `[id]/route.ts` and `[id]/messages/route.ts` scope every read/write to `session.primaryOrganisationId` through the service-role client; internal messages are never returned to customers.
- Status uses the existing constraint values `open`, `pending`, `resolved`, `closed`; priority uses `low`, `normal`, `high`, `urgent`.
- Support is linked from the signed-in header and footer, but excluded from `robots.txt` and `sitemap.xml` via `noindex`.

### Org switcher (WEB-P2-29)

- `SITE_ORG_COOKIE` (`poweros_site_org`) records the active membership; `getSiteSession()` resolves it before falling back to the first membership.
- `POST /api/auth/switch-org` validates that the requested org belongs to the signed-in user, then sets the cookie; `components/org-switcher.tsx` only renders for accounts with two or more memberships.
- Dashboard, billing and support all read `session.primaryOrganisationId`, so one switch updates every portal surface after `router.refresh()`.
- Logout clears the org cookie along with the access/refresh cookies.

### SEO and analytics (W9)

- Added `app/sitemap.ts` (17 public routes), `app/robots.ts` (private routes disallowed), `app/opengraph-image.tsx` and `app/icon.tsx` (both on the Edge runtime to avoid a Windows prerender bug in the Node OG renderer).
- `lib/seo.ts` supplies per-page canonical, OpenGraph and Twitter metadata to all public routes; `app/layout.tsx` sets `metadataBase` from `NEXT_PUBLIC_WEBSITE_URL`, embeds Organization + SoftwareApplication JSON-LD, and conditionally loads Plausible when `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` is set.
- `app/faq/page.tsx` adds FAQPage JSON-LD from the shared `FAQS` catalogue.
- `.env.example` documents `NEXT_PUBLIC_PLAUSIBLE_DOMAIN`.

### Verification for this block

- `pnpm typecheck` and `pnpm build` clean in `apps/saas-website` (50 routes).
- Live checks on `3003`: `/api/status` `200`, `/sitemap.xml` `200 application/xml`, `/robots.txt` `200 text/plain`, `/opengraph-image` `200 image/png`, `/icon` `200 image/png`, `/support` `307` to `/auth/login?next=/support`, `/api/support/tickets` `401`, `GET /api/auth/switch-org` `405` (POST-only).
- `pnpm lifecycle:sweep` returned `{"ok":true,"expired":0,"dunningSuspended":0,"remindersSent":0,"expiredNoticesSent":0,"skipped":0,...}`.
- No seed data or ticket fixtures were inserted during verification.

## Fifth block — durable email outbox (SH-P0-06 / DB-C4 / DB-H5 / DB-H6 / DB-L2)

### Outbox service

Migration `supabase/migrations/20270201030000_email_outbox.sql` was applied. `public.email_outbox` stores every transactional email with a unique idempotency key, rendered template context, status (`pending`/`sending`/`sent`/`failed`/`dead`), attempts, next attempt time, lock metadata, provider message id and error. No seed rows were inserted.

`services/email/server.js` was replaced with a durable worker:

- `POST /send` enqueues; duplicate idempotency keys return the existing row with `duplicate: true`.
- A polling worker claims due rows with `FOR UPDATE SKIP LOCKED`, reclaims stale locks after five minutes, and retries with exponential backoff (up to five attempts).
- Transports: `console`/`memory`, signed `webhook`, and a real `resend` HTTP adapter (`RESEND_API_KEY`). `EMAIL_TRANSPORT` selects one.
- Token auth is now mandatory unless `EMAIL_ALLOW_UNAUTH=1`; `/messages` and `/outbox` require `EMAIL_ALLOW_MESSAGE_INSPECT=1`, and logs contain only message id, template and transport — never recipient, subject or body.
- `GET /health` reports transport and outbox status counts; `POST /outbox/run` drives one sweep synchronously.
- `services/email/templates.js` server-renders allow-listed templates for verification, leads, receipts, trial lifecycle, dunning, platform invites, support and smoke tests. Raw caller HTML is retained only as an explicit fallback.

### Callers moved onto the outbox

- `/api/auth/signup` uses `signup:<userId>:verification`.
- `/api/lead` uses `lead:<leadId>:sales` and `lead:<leadId>:confirmation`; the latter is a real customer acknowledgement with a response window.
- `/api/cron/lifecycle` uses daily keys per subscription for trial reminder/expiry emails.
- `/api/subscribe/webhook` uses `payment:<eventId>:receipt`.
- ERP dunning uses `dunning:<orgId>:reminder:<n>`.
- Platform invitations use `platform-invite:<invitationId>`.

All three app email clients accept `idempotencyKey`; config is documented in `services/email/.env.example`, `apps/saas-website/.env.example` and `pnpm dev:email`.

### Verification

- Live `/send` smoke test returned `sent` after one attempt, duplicate send returned `duplicate: true`, and the smoke row was deleted.
- Website typecheck and build remained clean; ERP typecheck remained clean.
- Email service restarted on `4000` and `/health` reports `outbox.configured: true`.

## Sixth block — CRM and support SLAs (W10 / PLAT-H26)

Migration `supabase/migrations/20270201040000_crm_sla_workflow.sql` was applied. It adds database-owned SLA clocks, not just UI labels:

- `saas_leads`: `priority`, `source`, `assigned_to`, `sla_due_at`, `first_contacted_at`, `resolved_at`.
- Lead SLA: urgent 1h, high 4h, normal 24h, low 72h; demo requests are capped at 2h. Changing priority or source recalculates the clock.
- Lead status transitions stamp `first_contacted_at` and `resolved_at` and clear them when reopened.
- `support_tickets`: `sla_due_at`, `first_response_at`, `resolved_at`, with the same priority-based targets and a trigger that stamps `first_response_at` on the first non-internal reply.
- Indexes cover open leads/tickets by SLA due time. No seed data was inserted.

### Website

- `/api/lead` accepts and validates `source` (`website`, `demo`, `contact`, `referral`); demo/contact forms send it explicitly. Demo leads are queued with a two-hour response promise, other leads with one business day.
- New email templates `lead_confirmation` (with response window), `support_new`, `support_ack` and `support_reply_internal` are queued durably. Ticket notifications use `support:<ticketId>:new`, `support:<ticketId>:ack` and `support-message:<messageId>:internal`. `SUPPORT_NOTIFICATION_EMAIL` falls back to `SALES_NOTIFICATION_EMAIL`.

### ERP `/platform`

- `/platform/leads` shows priority, source, assignee, SLA countdown/overdue badge, first-contact time and an “Overdue SLA” filter. Staff can save priority, assignment and internal notes, or transition status through one audited `updateCrmLead()` action; `setLeadStatus()` remains as a compatibility wrapper.
- `/platform/support` now has a real ticket workspace: ticket list with SLA state, subject/body, status/priority/assignee controls, message history, customer replies and internal notes via `updateSupportTicket()` / `replySupportTicket()`. All mutations write `platform_audit_logs`.
- Staff assignment is validated against active `platform_users` before it is persisted.

### Verification

- `pnpm typecheck` clean in `apps/erp` and `apps/saas-website`; `pnpm build` clean in `apps/saas-website` (48 routes).
- Database trigger checks used a temporary lead and ticket: demo lead SLA 2h, urgent ticket SLA 1h, first-contact and first-response stamps set; all three rows were deleted afterwards.
- Live `/api/lead` POST created a demo lead with `source=demo`, a 2h SLA and one queued `lead_confirmation` email; both rows were deleted after verification.
- `/platform/leads` and `/platform/support` return `307` to `/login` for unauthenticated requests (no 500s). No seed data remains.

## Seventh block — actionable onboarding (WEB-P1-19 / SH-P0-08 partial)

Migration `supabase/migrations/20270201050000_onboarding_actions.sql` adds three service-role-only RPCs; the website has a service-role session but no tenant JWT claim, so it cannot reuse the current-org ERP paths directly.

- `invite_org_staff(org_id, email, role, branch_id)` revokes any open invite for that email, inserts a new 14-day invitation, and validates the role against the ERP role list. Owner is not offered.
- `link_staff_portal_membership(user, email)` joins an invited staff member to `organization_members`. It accepts invitations that are still open or already claimed by that same user, because the auth trigger `sync_auth_to_customer()` claims the invitation before the signup API returns.
- `import_starter_catalogue(org_id)` inserts eight editable starter products once per organisation and reports `skipped: true` on later calls. It inserts nothing until the customer clicks the button.

### Website

- `/auth/signup?email=…&staff=1` pre-fills the invited email and switches the form into staff mode. The signup API sets `is_staff=true` metadata, skips `provision_self_serve_org()` so no second tenant is created, and links the user to the inviter's organisation.
- `/api/onboarding/invite` lists and sends organisation-scoped invitations. Each send queues a durable `staff_invitation` email with `staff-invite:<invitationId>` and a signup link.
- `/api/onboarding/catalogue` is a user-triggered, idempotent starter import. Neither endpoint trusts a caller-supplied organisation id.
- Steps 3 and 4 of the seven-step wizard now perform real actions instead of saying "do this later in the ERP".

### Verification

- `invite_org_staff()` returned an invitation with a 14-day expiry.
- `import_starter_catalogue()` returned `imported: 8`, then `imported: 0, skipped: true` on the second call.
- `link_staff_portal_membership()` was tested in both the open-invitation and auth-trigger-claimed ordering.
- All temporary invitations, memberships and starter products were deleted afterwards; no seed data remains.
- `pnpm typecheck` and `pnpm build` clean in `apps/saas-website` (50 routes).
- Live checks: `/api/status` `200`, `/auth/signup?staff=1` `200`, `/onboarding` `200`, `/api/onboarding/invite` `401` signed out, `/api/onboarding/catalogue` `401` signed out.
- Email service `/health` reports `outbox.configured: true` after restart with the new template.

## Eighth block — coupons and plan-change proration (WEB-P0-08 partial)

Migrations `20270201070000_billing_coupons_proration.sql` and `20270201070001_plan_change_rate_fix.sql` add the discount and upgrade primitives without seeding any coupon rows. `subscription_invoices` now records `billing_reason`, `subtotal_minor`, `discount_minor`, `credit_minor`, `coupon_code`, `from_plan_id` and `proration_days`.

- `preview_coupon(code, plan, amount)` validates active window, minimum spend, plan group, global cap and percent/flat value, returning an inclusive discount in minor units.
- `redeem_coupon(...)` is service-role-only, enforces one redemption per coupon per organisation, increments the redemption counter and ties the discount to an invoice.
- `calculate_plan_change(org, new_plan, now)` is service-role-only. It quotes unused time on the current plan and the prorated charge for the target plan using **plan billing intervals** (30/365 days), not the 14-day trial period. The later rate-fix migration corrects this for trialing subscriptions.
- `settle_subscription_payment()` now branches on `billing_reason = 'plan_change'`: it replaces the current term with a full new term instead of extending the old one, resets dunning/payment-failure state, and includes coupon/credit detail in the subscription event. Existing purchase and webhook settlement behaviour is unchanged.

### Website

- `/subscribe` accepts an optional `coupon_code`. A new `?change=1` mode calls `calculate_plan_change()` and submits `mode: "plan_change"`.
- `/api/subscribe` computes subtotal → unused credit → coupon → tax entirely from service-role RPC values, creates the Razorpay order for the final inclusive amount, records the coupon redemption against the invoice, and returns a price breakdown.
- `/billing` now has a **Change plan** link alongside cancel/resume.
- A downgrade that prices to zero after credit (or a 100% coupon) is settled immediately without opening Razorpay; the browser redirects straight back to `/billing`.

### Verification

- `calculate_plan_change()` for Vision Plus Opticals moving from monthly starter to monthly growth returned `charge_minor: 139953`, `credit_minor: 46620`, `net_minor: 93333` for 14 remaining days.
- A temporary `QA10` 10% coupon returned `discount_minor: 4990` for a 49900 inclusive amount; `redeem_coupon()` succeeded once and rejected a second redemption.
- The temporary coupon, redemption and invoice were deleted; counts returned to zero.
- `pnpm typecheck` and `pnpm build` clean in `apps/saas-website` (48 routes).
- Website restarted on `3003`; `/`, `/subscribe`, `/billing`, `/api/status` and `/sitemap.xml` returned `200`, signed-out `/api/subscribe` returned `401`.
- Razorpay test keys, webhook secret and real authenticated checkout still need to be configured before a live coupon/plan-change payment can be exercised end to end.

## Ninth block — identity/membership sync (SH-P0-08 / DB-H2)

Migration `supabase/migrations/20270201080000_identity_membership_sync.sql` closes the Phase 1 requirement that every provisioning path produce both ERP `profiles` and portal `organization_members`. No tenant rows are seeded; the migration only reconciles records that already exist.

- `sync_profile_to_membership()` runs after profile insert or `org_id`/`role_key` update. It maps `owner` → `owner`, `admin` → `admin`, and every other ERP role → `staff`, then upserts the matching membership.
- `sync_membership_to_profile()` runs after membership insert or key update. When the user has a profile in the same org it only syncs portal role keys (`owner`/`admin`/`staff`) on update, so specialised ERP roles such as `branch_manager` are not downgraded. When the user has no profile anywhere, it creates an approved, active profile using the auth user's full name (or email local part) and the org's first active branch. A user with a profile in another org is left alone, preserving the portal org switcher.
- `reconcile_identity_memberships()` is service-role-only and idempotent. It backfills missing memberships from profiles, missing profiles from memberships, and mismatched portal role keys, returning counts for each category.

### Verification

- Backfill on the two live profiles created the two missing `organization_members` rows; a second call returned all zero counts.
- Temporary round trip: a membership inserted for an auth user with no profile created an approved `owner` profile; changing that profile to `admin` updated the membership to `admin`. The temporary org, profile, membership, seeded pages/permissions/usage and audit rows were removed; final counts returned to the baseline `2` profiles / `2` memberships.
- `pnpm typecheck` is not required for this database-only block; no app source changed.

## Tenth block — refresh-token sessions (WEB-P0-02 / SH-P1-01 partial)

The website no longer treats a ~1h Supabase access token as a session. ERP already used `@supabase/ssr` with cookie refresh in `src/middleware.ts`; the website now has an equivalent server-side rotation path.

- `lib/cookie-constants.ts` is the single source for the four website cookie names, their httpOnly/lax/secure attributes, and the 1h access / 30d refresh TTLs.
- `middleware.ts` runs on pages and non-auth APIs. It calls `supabase.auth.setSession()` with the two cookie values; Supabase refreshes when the access token is expired. Rotated tokens are written back to the response and also injected into the current request headers, so the route handler or server component sees the new token on the same request. Invalid/expired refresh tokens clear both cookies.
- `/api/auth`, `/api/cron`, `/webhooks`, static files, sitemap/robots and favicon/OG/image routes are excluded, so login, callback, reset, lifecycle and webhook responses own their own cookies.
- `lib/auth.ts` now verifies with `setSession()` instead of `getUser(accessToken)`. This keeps a page alive if middleware did not run (for example a direct server render without the matcher).
- `lib/session.ts` reuses the shared constants so initial login cookies and middleware-rotated cookies have identical attributes and TTLs.

### Verification

- `pnpm typecheck` and `pnpm build` clean in `apps/saas-website`; the build reports an active `Middleware` bundle.
- Website restarted on `3003`; `/api/status` returned `200`.
- A temporary confirmed auth user signed in normally. Its access token was rewritten with `exp: 1` and sent with the valid refresh token to `/onboarding`. The middleware refreshed it, `/onboarding` returned `200`, and both `poweros_site_session` and `poweros_site_refresh` were present as new non-empty `Set-Cookie` values. The temporary user and its auth-trigger-created customer row were deleted; no test data remains.
- Expiry-warning/re-auth UI and shorter org/consent cookie TTLs remain open under `SH-P1-01`.

## Eleventh block — SECURITY DEFINER grant allowlist (SH-P0-07 / DB-C1)

`supabase/migrations/20270101000000_complete_grants_allowlist.sql` was applied to the live database. It revokes `PUBLIC`/`anon`/`authenticated` execute and grants only `service_role` for the 13 named sensitive signatures, including `backfill_grandfather_subscriptions()`, `refresh_subscription_usage()`, `seed_site_pages(uuid)`, `backup_tables()`, `org_for_host(text)` and `entitlement_log_only(...)`. The migration ends with an assertion, and `supabase/tests/rls_audit.sql` contains the matching structural check.

A follow-up migration `20270201080001_identity_sync_grants.sql` closes the two definer trigger functions added by the membership-sync block. Trigger execution does not require a tenant `EXECUTE` grant, so revoking them does not affect inserts/updates.

### Verification

- Pre-apply query showed all 13 signatures already tenant-denied and service-role-granted; the applied migration therefore made no behavioural change but provides the forward apply evidence and assertion.
- Post-apply query confirmed `anon_exec = false`, `auth_exec = false` and `service_exec = true` for all 13.
- `sync_profile_to_membership()`, `sync_membership_to_profile()` and `reconcile_identity_memberships()` are all tenant-denied and service-role-granted; the latter still returns zero pending reconciliations.

## Twelfth block — platform session inventory (P9 / PLAT-H03 partial)

Migration `supabase/migrations/20270201090000_platform_session_inventory.sql` adds two service-role-only RPCs. `platform_list_auth_sessions()` returns only non-sensitive fields for active platform staff sessions (id, user, email, role, timestamps, IP, user agent, assurance, tag); `platform_revoke_auth_session(uuid)` deletes one session after confirming its owner is still an active `platform_users` row. Both are `SECURITY DEFINER` with pinned `search_path` and no tenant grants.

### ERP `/platform`

- `/platform/security` now renders an **Active platform sessions** table with signed-in age, expiry, IP, device, assurance level and a revoke action.
- `revokePlatformAuthSession()` is gated to `super_admin`/`engineer`, validates the UUID, refuses to revoke the caller's current session (read from the verified JWT `session_id` claim), writes a `platform_audit_logs` row and revalidates the page.
- The existing `signOutOtherSessions()` action and admin-page control remain for all platform roles.

### Verification

- `pnpm typecheck` and `pnpm build` clean in `apps/erp` (105 routes; only pre-existing ESLint warnings).
- `/platform/security` returns `307` to `/login` for an unauthenticated request.
- Database round trip with a temporary platform engineer and auth session: list returned the session with the expected user agent/IP/assurance, `platform_revoke_auth_session()` returned `true`, and a second list returned empty. The temporary auth user, platform user, auth session and auth-trigger customer row were deleted; no test data remains.
- SSO/SAML and SCIM remain open. TOTP recovery-code UI is wired but the live Supabase Auth project has recovery codes disabled.

## Thirteenth block — vaulted payment methods and recurring renewals (WEB-P0-05)

Migrations `20270201100000_payment_methods_vaulting.sql` and
`20270201100001_payment_method_provider_ids.sql` were applied. They add the
missing ERP `payment_methods` configuration table (RLS-scoped to organisation
members, no seeded rows), `organizations.razorpay_customer_id`, and a
`vaulted_payment_methods` table that stores only Razorpay customer/token/mandate
identifiers plus display metadata. No PAN, CVV, UPI PIN or other cardholder data
is persisted. All six new RPCs and the provider-id lookup are
`SECURITY DEFINER`, pinned to `search_path = public`, and granted only to
`service_role`.

### Website

- `lib/razorpay-vault.ts` creates/reuses a Razorpay customer, reads token details
  from Razorpay, vaults the token from a captured payment, and deletes tokens
  when a customer removes a saved method. Token/mandate extraction tolerates
  card, UPI, wallet and EMI shapes; a missing token is a normal no-op.
- `/billing` now lists saved methods with brand, last four digits, expiry,
  default and auto-pay badges. Customers can set a default or remove a method;
  removing it also deletes the token at Razorpay. The current-plan summary shows
  the default method instead of the old placeholder text.
- `POST /api/billing/payment-methods` is organisation-scoped through
  `session.primaryOrganisationId` and service-role RPCs.
- Checkout creates a Razorpay customer and passes `customer_id`, a mandate token
  request and `recurring: "preferred"` only when
  `RAZORPAY_RECURRING_ENABLED=true`. The feature is disabled by default so the
  current one-time, signature-verified settlement path is unchanged.
- `/api/subscribe/confirm` and the signed Razorpay webhook both vault a token
  after settlement. A `payment.failed` event with `error_reason=upi_dummy_payment`
  is treated as successful mandate registration, not dunning.
- `lib/renewals.ts` runs from `POST /api/cron/lifecycle`. When recurring is
  enabled, it schedules a separate Razorpay order 40–96 hours before period end
  with `notification: { token_id, payment_after }`. The signed `payment.captured`
  webhook settles the matching renewal invoice, so no token is used directly by
  the scheduler. Duplicate schedules are suppressed by an issued renewal invoice
  with the same `due_at`.

### Verification

- `pnpm typecheck` and `pnpm build` clean in `apps/saas-website`; the build now
  includes `/api/billing/payment-methods` and reports 48 generated pages.
- Website restarted on `3003`; `/`, `/pricing`, `/api/status` returned `200`,
  signed-out `/billing` returned `307`, signed-out
  `/api/billing/payment-methods` returned `401`, and unauthenticated
  lifecycle returned `401`.
- Authorized lifecycle sweep returned `renewalsDisabled: true` with zero errors
  while `RAZORPAY_RECURRING_ENABLED` is unset.
- Database round trip: first vaulted token became default, second did not;
  `billing_get_default_payment_method()` returned the recurring first token;
  setting default to a non-recurring second token stored it but correctly
  returned no auto-pay method; deleting the default promoted the remaining
  active method. Missing method IDs returned `false`. The temporary organisation
  and all trigger-created rows were deleted; no test data remains.
- `has_function_privilege()` confirmed every new RPC is denied to
  `authenticated` and granted to `service_role`; `vaulted_payment_methods` is
  likewise tenant-denied.
- Live end-to-end mandate registration and renewal debit still require Razorpay
  test-mode keys, a webhook secret and `RAZORPAY_RECURRING_ENABLED=true`.

## Fourteenth block — MFA enforcement and recovery codes (W3 / WEB-P1-06)

The website previously allowed TOTP enrollment but never required the second
factor at sign-in. That is now closed:

- `POST /api/auth/login` checks for a verified TOTP factor and the session's AAL.
  When a second factor is needed it keeps the `aal1` session in httpOnly cookies
  for the challenge, but returns `mfa_required: true` and the factor id instead
  of treating login as complete.
- `middleware.ts` asks Supabase for `getAuthenticatorAssuranceLevel()` on every
  authenticated protected request. An `aal1` session with an available `aal2`
  level is redirected to `/auth/mfa` for pages and rejected with `403` for
  non-auth APIs, so protected data cannot be read before verification.
- `/auth/mfa` accepts either a TOTP code (challenge → verify) or an unused
  recovery code, then redirects to the original internal `next` path.
- The sensitive `/api/auth` endpoints excluded from middleware (change password,
  organisation switch) now check AAL themselves and return `403` until MFA is
  complete.
- `/account/security` now shows recovery-code status and can generate or
  regenerate a set. Codes are displayed once, grouped in fours, with a copy
  action; no plaintext code is stored or logged by PowerOS.
- Recovery codes use Supabase Auth's native `auth.mfa.recoveryCodes.*` API with
  `experimental.recoveryCodes: true` in the website Supabase client. They are
  single-use, server-hashed and locked out after repeated wrong attempts by
  Supabase. No custom code table or application secret was introduced.

### Verification

- `pnpm typecheck` and `pnpm build` clean in `apps/saas-website`; the build
  reports 49 generated pages and the new `/auth/mfa`, `/api/auth/mfa/recovery`
  and `/api/auth/mfa/recovery/verify` routes.
- Signed-out checks: `/auth/mfa` `200`, `/api/auth/mfa/factors` and
  `/api/auth/mfa/recovery` `401`, `/billing` and `/account/security` `307`.
- Temporary confirmed QA Auth user (no tenant seed data): initial login had no
  MFA requirement; TOTP enroll → challenge → verify succeeded; factors listed
  one verified TOTP factor; a later password login correctly returned
  `mfa_required: true` with a factor id, and `/api/billing/payment-methods`
  returned `403` at `aal1`.
- Recovery-code generation returned the expected friendly error:
  `Recovery codes are not enabled for this Supabase project.` Enabling recovery
  codes in the Supabase Auth configuration is required before that UI can issue
  codes. The temporary user, factor, sessions, identities, refresh tokens and
  auth-trigger customer row were deleted; final counts were zero.
- SSO/SAML, SCIM and email change remain open.
