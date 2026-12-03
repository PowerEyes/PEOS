import { readFileSync } from "fs";
import { resolve } from "path";

/** Load local website env without overriding real process environment values. */
function loadLocalEnv(file) {
  try {
    const text = readFileSync(resolve(process.cwd(), file), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
    }
  } catch {
    // The env file is optional when CI supplies real environment variables.
  }
}

loadLocalEnv("apps/saas-website/.env.local");

const base = (process.env.WEBSITE_URL || process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003").replace(/\/$/, "");
const secret = process.env.CRON_SECRET;

if (!secret) {
  console.error("CRON_SECRET is required (set it in apps/saas-website/.env.local or the environment).");
  process.exit(1);
}

const response = await fetch(`${base}/api/cron/lifecycle`, {
  method: "POST",
  headers: { Authorization: `Bearer ${secret}` },
});
const body = await response.text();

if (!response.ok) {
  console.error(`Lifecycle sweep failed (${response.status}): ${body}`);
  process.exit(1);
}
console.log(body);
