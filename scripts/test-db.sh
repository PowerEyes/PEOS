#!/usr/bin/env bash
# Run every SQL test (supabase/tests/*.sql) against a scratch database that already has all migrations applied.
# Each test runs in its own copy: pass TEMPLATE_DB (a migrated db) + ADMIN_URL (server connection), or just DATABASE_URL
# for a single shared scratch db (tests roll back their own data).
#   DATABASE_URL=postgres://... bash scripts/test-db.sh
# Plain Postgres (not Supabase) needs the auth stub + default privileges first; see CONTRIBUTING.md.
set -u; fail=0
for t in supabase/tests/*.sql; do n=$(basename "$t" .sql)
  if psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$t" >/tmp/dbtest.out 2>&1; then echo "PASS $n"; else echo "FAIL $n"; grep -E "ERROR|FAIL" /tmp/dbtest.out | head -3; fail=1; fi
done; exit $fail
