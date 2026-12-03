# Staging test plan

Goal: use PowerOS like a real optical shop for ~2 weeks on a separate "staging" copy, before real customers.

## 1. Set up staging (half a day)
1. New Supabase project `poweros-staging` (never reuse production). Run all migrations in `supabase/migrations`, in order.
2. New Vercel projects for erp, web, saas-website pointing at it (Preview/branch `staging`). Env vars: run `node scripts/preflight.mjs <app> <env-file>` until clean.
3. Razorpay **test mode** keys only. Drive/OCR/VAPID keys: test accounts. WhatsApp: your own number only.
4. Domains: `erp-staging.…`, `staging.…`. Add Supabase auth redirect URLs for them.
5. Run `node scripts/smoke.mjs <app> <url>` on each app. Fix every failure first.

## 2. Load real-looking data
- Import 50-100 customers, 30 frames, 10 lens types, 20 past prescriptions from the shop's Excel (use test phone numbers or yours — no real customers get messages).
- Create 2 branches, staff for each role (owner, branch manager, cashier, optometrist, lab).

## 3. Run the shop for a day, three times (week 1)
Walk this exact flow and tick it off:
1. Walk-in -> customer -> eye test -> **print prescription (A5 landscape)**.
2. Quotation -> convert to order with advance -> **print invoice** + receipt.
3. Lab job card print -> workshop stages -> QC -> ready (check Inbox, Finance pipeline pills).
4. Balance payment -> hand-over -> WhatsApp thank-you (consent gate).
5. Return / credit note, repair card, appointment slip.
6. Offline: switch the POS to airplane mode, sell cash, reconnect, check sync.
7. Month-end: accountant export, GST report, backup download.

## 4. Print acceptance (do first)
Print each document on the real printer (A5 landscape tray) and on "Save as PDF": prescription, invoice, receipt, credit note, repair, job card, appointment, buying list. Compare against your reference sheets; list differences. Check: logo shows, long invoice (10+ lines) flows to page 2, GSTIN/phone correct per branch.

## 5. Week 2: break it
- Second company signup (self-serve) and confirm it sees none of the first company's data.
- Wrong-role logins (cashier must not see Finance/Platform).
- Razorpay test payment, failed payment, refund, webhook replay.
- Slow 4G + phone browser for storefront and /my portal.

## 6. Exit criteria
No data-loss or wrong-money bug open; all prints accepted; smoke scripts green; backup restore tested once; sign-offs (legal, accountant, optometrist) obtained. Then go live with one branch.

Log every issue in one sheet: screen, steps, expected, actual, screenshot.
