import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const migrationsDir = new URL("../supabase/migrations/", import.meta.url);
const files = (await readdir(migrationsDir))
  .filter((file) => /^\d+_.+\.sql$/.test(file))
  .sort();

if (files.length === 0) {
  throw new Error(`No migrations found in ${join(process.cwd(), "supabase", "migrations")}`);
}

const seen = new Map();
const byContent = new Map();
for (const file of files) {
  const version = file.slice(0, file.indexOf("_"));
  const duplicate = seen.get(version);
  if (duplicate) {
    throw new Error(`Duplicate migration version ${version}: ${duplicate} and ${file}`);
  }
  seen.set(version, file);

  const sql = await readFile(new URL(file, migrationsDir), "utf8");
  const hash = createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
  const duplicateContent = byContent.get(hash);
  if (duplicateContent) {
    throw new Error(
      `Duplicate migration content: ${duplicateContent} and ${file}. ` +
        `Archive the superseded copy under supabase/migrations-archive/.`,
    );
  }
  byContent.set(hash, file);
}

const requiredReleaseMigrations = [
  "20270103000000_place_sale_service_org.sql",
  "20270104000000_service_role_context_fix.sql",
  "20270105000000_backfill_sale_events.sql",
];
for (const required of requiredReleaseMigrations) {
  if (!files.includes(required)) {
    throw new Error(`Required release migration is missing: ${required}`);
  }
}

console.log(
  `Validated ${files.length} unique migration versions, no duplicate content, ` +
    `and ${requiredReleaseMigrations.length} required release migrations.`,
);
