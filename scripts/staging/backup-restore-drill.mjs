// Disposable-staging backup/restore drill (§9.6).
//
// Restores a confirmed backup into a SEPARATE disposable database, then checks
// migration uniqueness and (optionally) expected row counts. It never writes
// to DATABASE_URL / LIVE_DATABASE_URL and refuses to run if hosts match.
//
// Required env:
//   DRILL_RESTORE_DATABASE_URL   disposable restore target
//   DRILL_LIVE_DATABASE_URL      live host for distinctness check (or DATABASE_URL)
//   DRILL_BACKUP_PATH            non-empty pg_restore-compatible backup
//   DRILL_BACKUP_CONFIRMED=1
//   DRILL_CONFIRMED_BY           operator identity
// Optional:
//   DRILL_EXPECTED_COUNTS_PATH   JSON object, e.g. {"sales":12,"audit_log":34}
//   DRILL_SSL=0                  disable TLS (default: TLS with relaxed verify)

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { Client } from "pg";

function fail(message) {
  console.error(`BACKUP/RESTORE DRILL ABORTED: ${message}`);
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

for (const key of ["DRILL_RESTORE_DATABASE_URL", "DRILL_BACKUP_PATH", "DRILL_CONFIRMED_BY"]) {
  if (!process.env[key]) fail(`${key} is required`);
}
if (process.env.DRILL_BACKUP_CONFIRMED !== "1") fail("Set DRILL_BACKUP_CONFIRMED=1 after taking the backup");
if (!existsSync(process.env.DRILL_BACKUP_PATH)) fail("DRILL_BACKUP_PATH does not exist");
if (statSync(process.env.DRILL_BACKUP_PATH).size === 0) fail("DRILL_BACKUP_PATH is empty");

const liveRaw = process.env.DRILL_LIVE_DATABASE_URL || process.env.DATABASE_URL;
if (!liveRaw) fail("DRILL_LIVE_DATABASE_URL (or DATABASE_URL) is required for distinctness check");
const live = endpoint(liveRaw, "DRILL_LIVE_DATABASE_URL");
const target = endpoint(process.env.DRILL_RESTORE_DATABASE_URL, "DRILL_RESTORE_DATABASE_URL");
if (live.host === target.host || live.key === target.key) {
  fail("Restore target resolves to the live host; use an isolated disposable database");
}

const restoreCmd = process.platform === "win32" ? "where" : "which";
const probe = spawnSync(restoreCmd, ["pg_restore"], { encoding: "utf8" });
if (probe.status !== 0) fail("pg_restore is not available; restore evidence cannot be produced");

const ssl = process.env.DRILL_SSL === "0" ? false : { rejectUnauthorized: false };
const client = new Client({ connectionString: process.env.DRILL_RESTORE_DATABASE_URL, ssl, connectionTimeoutMillis: 10_000 });

async function main() {
  const restore = spawnSync(
    "pg_restore",
    ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--dbname", process.env.DRILL_RESTORE_DATABASE_URL, process.env.DRILL_BACKUP_PATH],
    { encoding: "utf8" },
  );
  if (restore.status !== 0) {
    fail(`pg_restore failed: ${(restore.stderr || restore.stdout || "unknown error").trim().slice(0, 800)}`);
  }
  console.log(`Restored backup into disposable database on ${target.host}`);

  const verify = spawnSync(process.execPath, ["scripts/verify-migrations.mjs"], { encoding: "utf8" });
  if (verify.status !== 0) fail(`Migration verification failed after restore: ${(verify.stderr || verify.stdout || "").trim().slice(0, 800)}`);
  console.log(verify.stdout.trim());

  await client.connect();
  const { rows: [{ db }] } = await client.query("select current_database() as db");
  console.log(`Connected to restored database ${db}`);

  const tables = ["sales", "stock_movements", "audit_log", "customers"];
  const actual = {};
  for (const table of tables) {
    const { rows } = await client.query(`select count(*)::int as n from public.${table}`);
    actual[table] = rows[0].n;
  }
  console.log(`Row counts after restore: ${JSON.stringify(actual)}`);

  if (process.env.DRILL_EXPECTED_COUNTS_PATH) {
    const expected = JSON.parse(readFileSync(process.env.DRILL_EXPECTED_COUNTS_PATH, "utf8"));
    for (const [table, n] of Object.entries(expected)) {
      if (actual[table] !== Number(n)) fail(`Row count mismatch for ${table}: expected ${n}, got ${actual[table]}`);
    }
    console.log("Expected row counts matched.");
  } else {
    console.log("No expected-counts file supplied; operator must sign off on the printed counts.");
  }

  await client.query(
    `create table if not exists public.poweros_restore_drills (
       id bigserial primary key,
       confirmed_by text not null,
       restored_db text not null,
       counts jsonb not null,
       at timestamptz not null default now()
     )`,
  );
  await client.query(
    "insert into public.poweros_restore_drills (confirmed_by, restored_db, counts) values ($1,$2,$3::jsonb)",
    [process.env.DRILL_CONFIRMED_BY, db, JSON.stringify(actual)],
  );
  console.log("Restore drill recorded in disposable database. This is NOT production evidence.");
}

main()
  .catch((error) => fail(error instanceof Error ? error.message : String(error)))
  .finally(() => client.end());
