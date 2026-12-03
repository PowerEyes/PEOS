# Go-live checklist (must be done by a person, in order)

1. `pnpm install && pnpm build` for both apps — **the code has never been compiled here** (no network). Fix any type errors first.
2. Run all migrations on a Supabase **staging** project, then `node scripts/verify-migrations.mjs`.
3. Set every variable in `.env.example` in Vercel (both apps). Rotate any key that has ever been in a zip/chat.
4. Razorpay: test-mode order → pay → webhook → sale created; then a wrong-amount attempt must be refused.
5. Google Drive: connect, "Back up now", confirm the file appears, download and open it. Then restore it into staging once.
6. Payroll: create a salary, generate a month, finalise, mark paid; log in as that employee and open their payslip.
7. Role tests: log in as each role (owner, admin, branch_manager, staff,
   optometrist, cashier, sales_executive, inventory_manager, lab_technician,
   accountant, receptionist) and confirm they cannot open pages/data outside
   their grant; confirm a second company's data is invisible. `admin` is the
   company-manager tier; `branch_manager` is the branch manager. Assert the
   cashier refund conflict explicitly: `credit_notes.issue` is granted in the
   catalogue but the owner/admin write trigger still refuses cashier refunds.
8. Supabase: enable daily backups/PITR, email confirmations, and set Site URL + Redirect URLs. Turn on leaked-password protection.
9. Load/abuse check: hit /api/coupon and /api/checkout repeatedly and confirm 429s.
10. Monitoring: connect Sentry (or Vercel logs alerts) and /api/health uptime check.

## Added in the production-readiness pass
- [ ] `pnpm install && pnpm build` for all four apps (not compiled in the audit environment).
- [ ] Apply migrations; on a database that already ran older names follow docs/MIGRATION_VERSION_CHANGES.md.
- [ ] `pnpm test:db` against a staging copy; `pnpm audit:links`; `pnpm test:unit`.
- [ ] saas-website env: NEXT_PUBLIC_ERP_URL, NEXT_PUBLIC_WEBSITE_URL, EMAIL_SERVICE_URL/TOKEN (optional), service role key.
- [ ] Set a free Gemini key in ERP Settings → AI prescription reader; try 3 real prescriptions.
- [ ] Activate and price plans in the platform console (they are seeded inactive).
- [ ] Rotate any key that was ever committed or shared (service role, Razorpay, HF token, DB password).

## Added 2026-11-30
- [ ] Razorpay dashboard: add webhook `https://<erp-host>/api/razorpay/webhook` (event `payment.captured`) with `RAZORPAY_WEBHOOK_SECRET` set in the ERP env; storefront webhook keeps its own URL.
- [ ] Owners/admins: enable two-step verification in Settings → Security.
- [ ] Legal pages (saas-website Terms/Privacy/Refund; storefront Shipping/Warranty/Prescription disclaimer) reviewed by counsel; set `NEXT_PUBLIC_COMPANY_NAME` / `NEXT_PUBLIC_SUPPORT_EMAIL`.
- [ ] Decide whether AI prescription reading stays enabled (sends images to a third party); consent text is in `packages/business-rules/src/ocr-consent.ts`.
