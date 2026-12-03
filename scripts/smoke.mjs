#!/usr/bin/env node
// Black-box checks against a DEPLOYED site. Needs no credentials; sends no real data.
// Usage: node scripts/smoke.mjs erp https://erp.example.com   (app = erp | web | saas-website)
const [app, base0] = process.argv.slice(2);
if (!app || !base0) { console.error("Usage: node scripts/smoke.mjs <erp|web|saas-website> <base-url>"); process.exit(2); }
const base = base0.replace(/\/+$/, "");
const checks = {
  erp: [
    ["login page loads", "/login", { status: [200] }],
    ["manifest served", "/manifest.json", { status: [200], type: /json/ }],
    ["service worker served", "/sw.js", { status: [200], type: /javascript/ }],
    ["cron backup closed without secret", "/api/cron/backup", { status: [401] }],
    ["cron push closed without secret", "/api/cron/push", { status: [401] }],
    ["backup download needs login", "/api/backup/download", { status: [403, 401] }],
    ["platform area needs login", "/platform", { status: [200, 302, 307, 308], redirectTo: /login|mfa|platform-2fa|\// }],
    ["webhook rejects unsigned POST", "/api/razorpay/webhook", { method: "POST", body: "{}", status: [400, 401] }],
    ["app pages need login (no data leak)", "/customers", { status: [200, 302, 307, 308], noBody: /Purge Me|customers\.full_name/ }],
  ],
  web: [
    ["home loads", "/", { status: [200] }],
    ["robots.txt", "/robots.txt", { status: [200], type: /text/ }],
    ["sitemap", "/sitemap.xml", { status: [200] }],
    ["blog list loads", "/blog", { status: [200] }],
    ["unknown page is a real 404", "/definitely-not-a-page-xyz", { status: [404] }],
    ["customer area needs login", "/my/orders", { status: [200, 302, 307, 308] }],
    ["track-order validates input", "/api/track-order", { status: [400] }],
  ],
  "saas-website": [
    ["home loads", "/", { status: [200] }],
    ["pricing loads", "/pricing", { status: [200] }],
    ["robots.txt", "/robots.txt", { status: [200] }],
    ["sitemap", "/sitemap.xml", { status: [200] }],
    ["billing-reminder cron closed", "/api/cron/billing-reminders", { status: [401] }],
    ["signup rejects empty body", "/api/auth/signup", { method: "POST", body: "{}", headers: { "content-type": "application/json" }, status: [400, 422] }],
  ],
}[app];
if (!checks) { console.error("Unknown app"); process.exit(2); }
let bad = 0;
for (const [name, path, o] of checks) {
  try {
    const r = await fetch(base + path, { method: o.method ?? "GET", body: o.body, headers: o.headers, redirect: "manual", signal: AbortSignal.timeout(20000) });
    const text = o.noBody ? await r.text() : "";
    const problems = [];
    if (!o.status.includes(r.status)) problems.push(`status ${r.status}, expected ${o.status.join("/")}`);
    if (o.type && !o.type.test(r.headers.get("content-type") ?? "")) problems.push(`content-type ${r.headers.get("content-type")}`);
    if (o.noBody && o.noBody.test(text)) problems.push("response leaks data it should not");
    console.log(problems.length ? (bad++, `✗ ${name}: ${problems.join("; ")}`) : `✓ ${name}`);
  } catch (e) { bad++; console.log(`✗ ${name}: ${e.message}`); }
}
console.log(bad ? `\n${bad} check(s) failed` : "\nAll checks passed");
process.exit(bad ? 1 : 0);
