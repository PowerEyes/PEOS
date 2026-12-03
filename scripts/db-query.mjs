import { Client } from "pg";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const sql = process.argv[2];
if (!sql) throw new Error("Usage: node scripts/db-query.mjs \"select ...\"");

const client = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

try {
  await client.connect();
  const result = await client.query(sql);
  console.log(JSON.stringify(result.rows, null, 2));
} finally {
  await client.end();
}
