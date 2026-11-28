// Applies the checked-in migration stream, then optional guarded data repairs,
// to a disposable staging database only.
//
// Refuses to run unless:
//   - STAGING_DATABASE_URL is set and resolves to a different host/ port than
//     the live DATABASE_URL (or LIVE_DATABASE_URL);
//   - a backup is confirmed and its file exists;
//   - an operator identity is supplied.
//
// Never uses DATABASE_URL for writes. Errors abort the run; no migration is
// silently skipped or hand-marked as applied.

import { Client } from "pg";
import { createHash } from "crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const REQUIRED = ["STAGING_DATABASE_URL", "STAGING_BACKUP_CONFIRMED", "STAGING_BACKUP_PATH", "STAGING_CONFIRMED_BY"];

function fail(message) {
  console.error(`STAGING RUN ABORTED: ${message}`);
  process.exit(1);
}

function endpoint(raw, label) {
  if (!raw) fail(`${label} is required`);
  try {
    const url = new URL(raw);
    if (!url.hostname || !url.username) fail(`${label} must include a host and user`);
    return {
      key: `${url.hostname.toLowerCase()}:${url.port || (url.protocol === "postgres:" ? "5432" : "5432")}/${url.pathname.replace(/^\//, "")}`,
      host: url.hostname.toLowerCase(),
    };
  } catch (error) {
    fail(`${label} is not a valid postgres URL (${error instanceof Error ? error.message : "parse error"})`);
  }
}

for (const key of REQUIRED) if (!process.env[key]) fail(`${key} is required`);
if (process.env.STAGING_BACKUP_CONFIRMED !== "1") fail('Set STAGING_BACKUP_CONFIRMED=1 after taking the backup');
if (!existsSync(process.env.STAGING_BACKUP_PATH)) fail("STAGING_BACKUP_PATH does not exist");
if (statSync(process.env.STAGING_BACKUP_PATH).size === 0) fail("STAGING_BACKUP_PATH is empty");

const staging = endpoint(process.env.STAGING_DATABASE_URL, "STAGING_DATABASE_URL");
const liveRaw = process.env.LIVE_DATABASE_URL || process.env.DATABASE_URL;
if (!liveRaw) fail("LIVE_DATABASE_URL (or DATABASE_URL) is required so the staging host can be checked for distinctness");
const live = endpoint(liveRaw, "LIVE_DATABASE_URL");
if (staging.key === live.key || staging.host === live.host) {
  fail("Staging endpoint resolves to the same host as the live database; use a disposable staging host");
}

const runRepairs = process.argv.includes("--repairs");
if (runRepairs && !process.env.STAGING_FINANCE_APPROVAL_REF) {
  fail("STAGING_FINANCE_APPROVAL_REF is required for the ORD-0003 repair");
}

const ssl = process.env.STAGING_SSL === "0" ? false : { rejectUnauthorized: false };
const client = new Client({ connectionString: process.env.STAGING_DATABASE_URL, ssl, connectionTimeoutMillis: 10_000 });

function checksum(sql) {
  return createHash("sha256").update(sql).digest("hex");
}

async function main() {
  await client.connect();
  await client.query("select set_config('poweros.staging_repair', '1', false)");
  await client.query("select set_config('poweros.staging_confirmed_by', $1, false)", [process.env.STAGING_CONFIRMED_BY]);
  if (runRepairs) {
    await client.query("select set_config('poweros.finance_approval_ref', $1, false)", [process.env.STAGING_FINANCE_APPROVAL_REF]);
  }

  const { rows: [{ current_db }] } = await client.query("select current_database() as current_db");
  console.log(`Connected to staging database ${current_db}`);

  await client.query(`
    create table if not exists public.poweros_migration_ledger (
      version text primary key,
      file text not null,
      checksum text not null,
      applied_at timestamptz not null default now(),
      applied_by text not null
    )
  `);

  const migrationDir = join(process.cwd(), "supabase", "migrations");
  const files = readdirSync(migrationDir).filter((f) => f.endsWith(".sql")).sort();
  const seen = new Set();
  for (const file of files) {
    const version = file.split("_")[0];
    if (seen.has(version)) fail(`Duplicate migration version ${version}`);
    seen.add(version);
  }

  let applied = 0;
  let skipped = 0;
  for (const file of files) {
    const version = file.split("_")[0];
    const sql = readFileSync(join(migrationDir, file), "utf8");
    const hash = checksum(sql);
    const { rows } = await client.query("select checksum from public.poweros_migration_ledger where version = $1", [version]);
    if (rows.length) {
      if (rows[0].checksum !== hash) {
        fail(`Migration ${file} changed after it was applied to staging; use a fresh clone / new version`);
      }
      skipped++;
      continue;
    }

    await client.query("begin");
    try {
      await client.query(sql);
      await client.query(
        "insert into public.poweros_migration_ledger (version, file, checksum, applied_by) values ($1, $2, $3, $4)",
        [version, file, hash, process.env.STAGING_CONFIRMED_BY],
      );
      await client.query("commit");
      applied++;
      console.log(`applied  ${file}`);
    } catch (error) {
      await client.query("rollback");
      fail(`${file} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (runRepairs) {
    const repairDir = join(process.cwd(), "supabase", "staging", "repairs");
    for (const file of readdirSync(repairDir).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(join(repairDir, file), "utf8");
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query("commit");
        console.log(`repair   ${file}`);
      } catch (error) {
        await client.query("rollback");
        fail(`${file} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  console.log(`Done: ${applied} migration(s) applied, ${skipped} already applied, repairs=${runRepairs ? "yes" : "no"}`);
}

main()
  .catch((error) => fail(error instanceof Error ? error.message : String(error)))
  .finally(() => client.end());
