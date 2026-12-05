#!/usr/bin/env node
// Checks a deployment's environment variables BEFORE going live. Reads .env-style files; never prints secret values.
// Usage: node scripts/preflight.mjs erp apps/erp/.env.production   (app = erp | web | saas-website | saas-platform)
import { readFileSync } from "node:fs";
const [app, file] = process.argv.slice(2);
const SPECS = {
  erp: {
    required: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_WEB_URL", "DOC_LINK_SECRET"],
    groups: {
      "Razorpay (subscriptions + refunds)": ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "NEXT_PUBLIC_RAZORPAY_KEY_ID"],
      "Google Drive backup": ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
      "Push notifications": ["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"],
      "Prescription OCR": ["OCR_SERVICE_URL", "OCR_SERVICE_TOKEN"],
    },
    secrets: ["SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET", "DOC_LINK_SECRET", "RAZORPAY_WEBHOOK_SECRET"],
    urls: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_WEB_URL"],
  },
  web: {
    required: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_WEB_URL"],
    groups: { "Online payments": ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"], "Preview from ERP": ["SITE_PREVIEW_KEY"], "Customer password reset": ["PASSWORD_RESET_SECRET"] },
    secrets: ["SUPABASE_SERVICE_ROLE_KEY", "RAZORPAY_WEBHOOK_SECRET", "SITE_PREVIEW_KEY", "PASSWORD_RESET_SECRET"],
    urls: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_WEB_URL"],
  },
  "saas-website": {
    required: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_ERP_URL", "CRON_SECRET"],
    groups: { "Emails (signup, reset, billing reminders)": ["EMAIL_SERVICE_URL", "EMAIL_SERVICE_TOKEN"] },
    secrets: ["SUPABASE_SERVICE_ROLE_KEY", "CRON_SECRET", "EMAIL_SERVICE_TOKEN"],
    urls: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_ERP_URL"],
  },
  "saas-platform": {
    required: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_PLATFORM_URL", "NEXT_PUBLIC_ERP_URL"],
    groups: { "Transactional email (invitations, notifications)": ["EMAIL_SERVICE_URL", "EMAIL_SERVICE_TOKEN"] },
    secrets: ["SUPABASE_SERVICE_ROLE_KEY", "EMAIL_SERVICE_TOKEN"],
    urls: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_PLATFORM_URL", "NEXT_PUBLIC_ERP_URL"],
  },
};
const spec = SPECS[app];
if (!spec || !file) { console.error("Usage: node scripts/preflight.mjs <erp|web|saas-website|saas-platform> <env-file>"); process.exit(2); }
const env = {};
for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (!m) continue;
  env[m[1]] = m[2].replace(/^["']|["']$/g, "").trim();
}
const has = (k) => Boolean(env[k]) && !/^(changeme|xxx+|your[-_ ]|<.*>)/i.test(env[k]);
let bad = 0, warn = 0;
const fail = (m) => { bad++; console.log(`  ✗ ${m}`); }, note = (m) => { warn++; console.log(`  ! ${m}`); };
console.log(`\nPreflight for ${app} (${file})\n\nRequired`);
for (const k of spec.required) has(k) ? console.log(`  ✓ ${k}`) : fail(`${k} is missing or still a placeholder`);
for (const [g, keys] of Object.entries(spec.groups)) {
  const set = keys.filter(has);
  console.log(`\n${g}`);
  if (set.length === keys.length) console.log("  ✓ complete");
  else if (set.length === 0) note(`not configured — this feature will be off`);
  else fail(`partly configured; missing ${keys.filter((k) => !has(k)).join(", ")}`);
}
console.log("\nSanity");
for (const k of spec.urls) if (has(k) && !/^https:\/\//.test(env[k]) && !/localhost|127\.0\.0\.1/.test(env[k])) fail(`${k} must start with https://`);
for (const k of spec.urls) if (has(k) && /localhost|127\.0\.0\.1/.test(env[k]) && process.env.NODE_ENV === "production") fail(`${k} points to localhost`);
for (const k of spec.secrets) if (has(k) && env[k].length < 24) fail(`${k} is too short to be safe (use 32+ random characters)`);
if (has("SUPABASE_SERVICE_ROLE_KEY") && env.SUPABASE_SERVICE_ROLE_KEY === env.NEXT_PUBLIC_SUPABASE_ANON_KEY) fail("SUPABASE_SERVICE_ROLE_KEY equals the anon key — wrong key pasted");
for (const k of Object.keys(env)) if (k.startsWith("NEXT_PUBLIC_") && /SERVICE_ROLE|SECRET|PRIVATE/.test(k)) fail(`${k} is exposed to browsers — remove the NEXT_PUBLIC_ prefix`);
if (has("VAPID_PUBLIC_KEY") && has("NEXT_PUBLIC_VAPID_PUBLIC_KEY") && env.VAPID_PUBLIC_KEY !== env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) fail("VAPID_PUBLIC_KEY and NEXT_PUBLIC_VAPID_PUBLIC_KEY differ");
if (has("RAZORPAY_KEY_ID")) console.log(`  i Razorpay mode: ${/^rzp_live_/.test(env.RAZORPAY_KEY_ID) ? "LIVE (real money)" : /^rzp_test_/.test(env.RAZORPAY_KEY_ID) ? "TEST" : "unrecognised key format"}`);
console.log(`\n${bad ? `✗ ${bad} problem(s)` : "✓ no blocking problems"}${warn ? `, ${warn} optional feature(s) off` : ""}\n`);
process.exit(bad ? 1 : 0);
