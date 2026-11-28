# Staging-only migration and repair harness

This directory is **not** part of the checked-in migration stream. Nothing here
has been applied to production or to the live development database.

`scripts/run-staging-migrations.mjs` will only run when all of the following are
true:

- `STAGING_DATABASE_URL` is set and resolves to a host **different** from
  `LIVE_DATABASE_URL` (or `DATABASE_URL`).
- A non-empty backup file exists at `STAGING_BACKUP_PATH` and
  `STAGING_BACKUP_CONFIRMED=1`.
- `STAGING_CONFIRMED_BY` names the operator.
- For `--repairs`, `STAGING_FINANCE_APPROVAL_REF` is supplied for the ORD-0003
  refund repair.

The runner keeps a checksum ledger in `public.poweros_migration_ledger`, applies
each migration in filename order inside a transaction, and aborts on the first
failure. It never writes through `DATABASE_URL`.

## Guarded repairs

`supabase/staging/repairs/` contains staging-only data repairs:

1. `01_ord_0003_refund_repair.sql` — reconciles ORD-0003/CN-0001 refund state.
2. `02_prescription_va_backfill.sql` — backfills missing prescription VA from
   linked eye examinations.
3. `03_customer_branch_backfill.sql` — derives missing `customer.branch_id` from
   the earliest attributable sale/exam.

Each repair refuses to run unless the runner has set
`poweros.staging_repair=1` and `poweros.staging_confirmed_by`, and each writes
an `audit_log` row before changing data. No production data is touched.

## Current status

No staging database, credentials, `psql`, `pg_restore`, `docker`, or `supabase`
CLI was available in this environment. The harness is supplied but **unexecuted**;
it is not release evidence. The production verdict remains **NO-GO**.
