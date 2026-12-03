# Go-live runbook (things only you can do)

Everything below needs a real network, real accounts or real devices, which the build environment does not have. Do them in this order. Tick each box only after you have seen the expected result.

## 1. Install and build (30 min)
```
pnpm install
pnpm -r build            # must finish with no errors in erp, web, saas-website
```
Expected: three successful builds. Send me the first error text if any app fails; most first-build failures are a missing type or import and are quick to fix.

## 2. Database
- Apply all migrations in `supabase/migrations` in order (`supabase db push`).
- Run the SQL tests against a **copy** of the database, never production: every file in `supabase/tests`.

## 3. Environment variables
```
node scripts/preflight.mjs erp apps/erp/.env.production
node scripts/preflight.mjs web apps/web/.env.production
node scripts/preflight.mjs saas-website apps/saas-website/.env.production
```
Fix every ✗. A `!` means that optional feature stays off. Generate secrets with `openssl rand -hex 32`; push keys with `npx web-push generate-vapid-keys`. Rotate any key that was ever pasted in a chat or committed.

## 4. Scheduled jobs (already declared in each app's `vercel.json`)
| App | Job | When | Needs |
|---|---|---|---|
| erp | `/api/cron/backup` | daily 2:00 IST | Google Drive connected |
| erp | `/api/cron/push` | every 5 min | VAPID keys. **Vercel free plan allows daily jobs only**: use a paid plan, or call the URL every 5 min from an external scheduler with header `Authorization: Bearer $CRON_SECRET` |
| saas-website | `/api/cron/billing-reminders` | daily 9:00 IST | `CRON_SECRET`, email service |

Check: open each URL in a browser without the secret → must say Unauthorized (401). With the header → JSON result.

## 5. Provider settings
- **Supabase → Auth → URL configuration**: add `https://<saas-website>/auth/reset-password` and the ERP and web URLs to redirect URLs.
- **Razorpay (test mode first)**: webhook URL `https://<erp>/api/razorpay/webhook` (subscriptions) and `https://<web>/api/razorpay/webhook` if the storefront takes payments; event `payment.captured`; paste the same secret into `RAZORPAY_WEBHOOK_SECRET`.
- **Google Cloud**: OAuth redirect URI = the one shown on ERP → Settings → Backup.

## 6. Live checks (use test mode / test accounts)
1. **Smoke test**: `node scripts/smoke.mjs erp https://<erp>` (same for `web`, `saas-website`). All ✓.
2. **Signup → trial**: sign up on the marketing site via `/pricing` → "Start trial" on a plan; confirm the trial plan is the one you picked and the verification email arrives (check Platform → Logs → Emails).
3. **Subscription payment**: pay an invoice with a Razorpay test card. Expect: invoice paid, subscription active, Platform → Metrics MRR rises, webhook row "processed" in Platform → Logs. Then break it on purpose (wrong secret) and confirm a "failed" row appears and **Replay** settles it after you fix the secret.
4. **Coupon and refund**: apply a coupon at checkout (discount shown, redemption recorded); issue a credit note from Platform → Billing and confirm Razorpay shows the refund.
5. **Drive backup**: connect Drive, press "Back up now", confirm the file appears in the "PowerOS Backups" folder and opens (gunzip → JSON).
6. **OCR**: upload a prescription photo; confirm text is read, and that a wrong token is refused.
7. **Push**: Settings → Security → turn on notifications on a phone and a computer; assign a colleague a task → their device gets the alert within 5 minutes.
8. **Offline sale**: open POS, switch the device to airplane mode, take a cash sale, reconnect; confirm it syncs once (no duplicate) and shows in Sales.
9. **Platform staff**: every platform user enrols 2FA **before** you enable the IP allowlist.
10. **Order states**: create an order with a lab job; check Sales, Website orders and the customer's "My orders" / Track order show the same progress words.

## 7. Before real customers
- Have a lawyer review privacy, terms and consent wording, and an accountant review GST invoices and the accountant export.
- Optometry and clinical text (Vision Check, Quality Check) needs sign-off from a qualified optometrist.
- Keep a restore drill on the calendar: restore last night's backup into a scratch database and open it.
