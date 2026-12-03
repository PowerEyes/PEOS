
## Platform & SaaS (added)
- [ ] Every platform user enrols two-step verification (`/platform-2fa`); confirm `PLATFORM_REQUIRE_2FA` is NOT `false` in production.
- [ ] Optionally set the platform IP allowlist (Platform → Security). Emergency override: env `PLATFORM_IP_ALLOWLIST_DISABLE=1`.
- [ ] Set `CRON_SECRET`, `NEXT_PUBLIC_SITE_URL`, `EMAIL_SERVICE_URL`/`EMAIL_SERVICE_TOKEN` on the website; schedule a daily GET to `/api/cron/billing-reminders` with `Authorization: Bearer <CRON_SECRET>`.
- [ ] Add the website's `/auth/reset-password` URL to Supabase Auth redirect URLs.
- [ ] Test a coupon, a Razorpay refund (test mode) and a credit note end to end.
- [ ] `apps/saas-platform` is retired (redirects/410). Remove it from deployment once ERP `/platform` is confirmed.
