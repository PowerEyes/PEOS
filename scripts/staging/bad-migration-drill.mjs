// Disposable-staging rollback drill (§9.7).
//
// Applies a deliberately bad statement inside a transaction, verifies that the
// transaction rolls back cleanly, and records the outcome in the DISPOSABLE
// database only. Never writes to DATABASE_URL / LIVE_DATABASE_URL.
//
// Required env:
//   DRILL_DATABASE_URL        disposable target (must differ from live host)
//   DRILL_LIVE_DATABASE_URL   live host for distinctness check (or DATABASE_URL)
//   DRILL_CONFIRMED_BY        operator identity
//   DRILL_BACKUP_CONFIRMED=1  operator confirms a backup exists

import { Client } from "pg";

function fail(message) {
  console.error(`BAD-MIGRATION DRILL ABORTED: ${message}`);
  process.exit(1);
}

function endpoint(raw, label) {
  if (!raw) fail(`${label} is required`);
  try {
    const url = new URL(raw);
    if (!url.hostname || !url.username) fail(`${label} must include host and user`);
    return { host: url.hostname.toLowerCase(), key: `${url.hostname.toLowerCase()}:${url.port || "5432"}/${url.pathname.replace(/^\//, "")}` };
  } catch (error) {
    fail(`${label} is not a valid postgres URL (${error instanceof Error ? error.message : "parse error"})`);
  }
}

for (const key of ["DRILL_DATABASE_URL", "DRILL_CONFIRMED_BY"]) if (!process.env[key]) fail(`${key} is required`);
if (process.env.DRILL_BACKUP_CONFIRMED !== "1") fail("Set DRILL_BACKUP_CONFIRMED=1 before the drill");

const liveRaw = process.env.DRILL_LIVE_DATABASE_URL || process.env.DATABASE_URL;
if (!liveRaw) fail("DRILL_LIVE_DATABASE_URL (or DATABASE_URL) is required for distinctness check");
const live = endpoint(liveRaw, "DRILL_LIVE_DATABASE_URL");
const target = endpoint(process.env.DRILL_DATABASE_URL, "DRILL_DATABASE_URL");
if (live.host === target.host || live.key === target.key) {
  fail("Drill target resolves to the live host; use an isolated disposable database");
}

const ssl = process.env.DRILL_SSL === "0" ? false : { rejectUnauthorized: false };
const client = new Client({ connectionString: process.env.DRILL_DATABASE_URL, ssl, connectionTimeoutMillis: 10_000 });

async function main() {
  await client.connect();
  const marker = `poweros_drill_${Date.now().toString(36)}`;
  await client.query("begin");
  let failedAsExpected = false;
  let failureMessage = "";
  try {
    await client.query(`create table public.${marker} (id int)`);
    // Deliberately invalid statement; must abort the transaction.
    await client.query("select 1 / 0");
  } catch (error) {
    failedAsExpected = true;
    failureMessage = error instanceof Error ? error.message : String(error);
  }
  await client.query("rollback");
  if (!failedAsExpected) fail("Bad statement unexpectedly succeeded; drill is invalid");

  const { rows } = await client.query("select to_regclass($1) as still_exists", [`public.${marker}`]);
  if (rows[0].still_exists) fail(`Rollback failed: ${marker} still exists`);

  const health = await client.query("select 1 as ok");
  if (health.rows[0].ok !== 1) fail("Database health check failed after rollback");

  await client.query(
    `create table if not exists public.poweros_rollback_drills (
       id bigserial primary key,
       confirmed_by text not null,
       marker text not null,
       expected_error text not null,
       at timestamptz not null default now()
     )`,
  );
  await client.query(
    "insert into public.poweros_rollback_drills (confirmed_by, marker, expected_error) values ($1,$2,$3)",
    [process.env.DRILL_CONFIRMED_BY, marker, failureMessage.slice(0, 500)],
  );

  console.log(`Rollback drill passed on ${target.host}: bad statement failed and transaction rolled back cleanly.`);
  console.log("Recorded in disposable database. This is NOT production evidence.");
}

main()
  .catch((error) => fail(error instanceof Error ? error.message : String(error)))
  .finally(() => client.end());
