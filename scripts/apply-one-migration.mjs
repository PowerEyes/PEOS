import { Client } from "pg";
import { readFileSync } from "fs";
import { resolve } from "path";

const file = process.argv[2];
if (!file) throw new Error("Usage: node scripts/apply-one-migration.mjs <migration.sql>");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

const sql = readFileSync(resolve(process.cwd(), file), "utf8");
const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

try {
  await client.connect();
  await client.query("begin");
  await client.query(sql);
  await client.query("commit");
  console.log(`Applied ${file}`);
} catch (error) {
  await client.query("rollback").catch(() => undefined);
  console.error(`Failed ${file}: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
