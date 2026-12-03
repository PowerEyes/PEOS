# SaaS website & platform — gap analysis vs real SaaS (Shopify / Zoho / Vyapar / Stripe-style)
Based on the route inventory (static review; nothing run in a browser). P0 = blocks selling, P1 = expected by buyers, P2 = polish/scale.

## A. SaaS selling website (apps/saas-website)
Today: home, /pricing, /contact, signup, login, verify-email, onboarding, dashboard, /api/lead. 7 public pages total.

| # | Gap | Real SaaS has | Pri |
|---|---|---|---|
| W1 | **No in-product paid checkout** (subscribe flow was retired; dashboard only shows plan) | Plan select → Razorpay/Stripe checkout → instant activation, GST invoice | P0 |
| W2 | No plan upgrade/downgrade/cancel/renew, payment-method and invoice download in customer dashboard | Billing portal | P0 |
| W3 | No forgot/reset password, no change password/email, no 2FA, no Google login | Standard auth | P0 |
| W4 | No free trial lifecycle (trial banner, expiry emails, grace, read-only mode) | 14-day trial + dunning | P0 |
| W5 | Pricing is static/thin: no monthly/annual toggle, no plan comparison table, no add-ons, no FAQ, no currency/GST note | Full pricing page | P1 |
| W6 | Missing marketing pages: Features/modules, per-industry (optical retail, clinics, labs), How it works, Customers/case studies, About, Security, Integrations, Changelog, Blog/Resources | 20–40 pages | P1 |
| W7 | No book-a-demo scheduler, no live chat/WhatsApp CTA, no product tour/video/screenshots | Demo funnel | P1 |
| W8 | Legal missing: Terms, Privacy, Refund/Cancellation, DPA, cookie consent | Required (esp. India DPDP, Razorpay) | P0 |
| W9 | SEO: no sitemap/robots/OG images/schema.org, no analytics (GA/PostHog), no conversion tracking | Yes | P1 |
| W10 | Lead capture goes to /api/lead only: no CRM pipeline/email follow-ups/UTM capture, no spam protection (captcha) | Yes | P1 |
| W11 | Onboarding: no guided setup (import customers/products, invite staff, branch, GST, sample data), no progress checklist | Yes | P1 |
| W12 | No help centre / docs / status page / in-app support from dashboard | Yes | P1 |
| W13 | Dashboard lacks: usage vs plan limits, team/users, branches, invoices, referral, notifications | Yes | P1 |
| W14 | No i18n (Hindi/Tamil), no accessibility audit, no cookie banner, no 404/error design | Nice | P2 |
| W15 | Responsive/visual QA not done; Tailwind tokens just unified | — | P1 |

## B. SaaS platform / super-admin (apps/saas-platform + ERP /platform)
Today: two overlapping consoles. saas-platform: organisations, invitations, billing, support, login. ERP /platform: companies (+activity/usage/records/support), plans, subscriptions, leads, announcements, backup, maintenance, security, admin.

| # | Gap | Real SaaS ops console has | Pri |
|---|---|---|---|
| P1 | **Two consoles with different data/screens** — pick one (ERP /platform is richer) and retire the other | One source of truth | P0 |
| P2 | No MRR/ARR, churn, trial→paid conversion, ARPU, cohort/revenue dashboards | Core metrics | P1 |
| P3 | No dunning: failed-payment retries, reminders, auto-suspend/reactivate, manual invoice/credit note/refund/coupon | Yes | P0 |
| P4 | No coupons/discount codes, referral, add-on & usage-based billing, tax/GST invoice settings | Yes | P1 |
| P5 | No impersonation ("login as tenant") with audit + break-glass UI (DB support access exists, UI thin) | Yes | P1 |
| P6 | No feature flags / per-tenant limits & entitlements editor (users, branches, storage, SMS, AI OCR) | Yes | P1 |
| P7 | Lead → demo → trial → paid pipeline not linked; no assign/follow-up/notes | CRM | P1 |
| P8 | Support: tickets exist but no SLA, canned replies, email-in/out, attachments, CSAT, tenant-facing ticket view | Yes | P1 |
| P9 | Platform staff RBAC (support / finance / engineer roles), staff 2FA, IP allowlist, session list | Yes | P0 |
| P10 | Tenant lifecycle: suspend/resume/offboard/export-my-data/delete (DPDP), data-retention jobs | Yes | P1 |
| P11 | Observability: error log, job/cron status, webhook delivery log + replay (Razorpay), email/SMS delivery log, uptime | Yes | P1 |
| P12 | Announcements/maintenance exist; no in-app banner delivery confirmation, targeting by plan | Yes | P2 |
| P13 | Backup UI exists (Drive); no restore drill, per-tenant restore, backup health alerts | Yes | P1 |
| P14 | Audit log viewer with filters/export across all platform actions | Yes | P1 |
| P15 | Plans: no versioning/grandfathering, no price-change rollout | Yes | P2 |
| P16 | Notifications to platform team (new signup, failed payment, ticket) via email/WhatsApp/Slack | Yes | P1 |

## C. Cross-cutting
Transactional emails (welcome, verify, invoice, trial-ending, payment-failed, receipt) templates; rate-limit/captcha on all public forms; E2E tests (Playwright) for signup→pay→login→ERP; staging environment; monitoring (Sentry); load/security test; real `pnpm build` and live Razorpay test mode run.

## Suggested build order
1. W1+W2+W3+W4+W8 (sell, bill, secure, legal) 2. P1+P3+P9 (single console, dunning, staff RBAC) 3. W5–W7, W11, W13 (conversion + activation) 4. P2, P5, P6, P7, P8, P10 5. rest.
