// Value: protects=deploy preflight gate incl. the new saas-platform spec, placeholder/leak/short-secret guards and exit codes;
//   fails_when=the "saas-platform" spec key is typo'd (usage exits 2 at deploy) or a placeholder/leak guard silently stops failing the build;
//   why_new=CI never runs scripts/preflight.mjs (only typecheck/lint/test:unit/verify-migrations) and no test references it;
//   seam=none; no_claim=real production env file contents and deploy tooling beyond this script.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../../scripts/preflight.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "powerosc-preflight-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));

function run(app, content = "") {
  const file = join(dir, `${app}.env`);
  writeFileSync(file, content);
  const res = spawnSync(process.execPath, [script, app, file], { encoding: "utf8" });
  return { status: res.status, out: `${res.stdout ?? ""}${res.stderr ?? ""}` };
}

const VALID_PLATFORM_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL=https://abc.supabase.co",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY=anon-key-payload-0123456789abcdefghijklmnop",
  "SUPABASE_SERVICE_ROLE_KEY=service-role-key-0123456789abcdefghij",
  "NEXT_PUBLIC_PLATFORM_URL=https://platform.test",
  "NEXT_PUBLIC_ERP_URL=https://erp.test",
  "",
].join("\n");

test("unknown app prints usage advertising saas-platform and exits 2", () => {
  const { status, out } = run("saas");
  assert.equal(status, 2);
  assert.match(out, /Usage:.*saas-platform/);
});

test("saas-platform is a recognized spec: missing required vars fail with exit 1", () => {
  const { status, out } = run("saas-platform", "");
  assert.equal(status, 1);
  assert.match(out, /Preflight for saas-platform/);
  assert.match(out, /NEXT_PUBLIC_PLATFORM_URL is missing/);
  assert.match(out, /NEXT_PUBLIC_ERP_URL is missing/);
  assert.match(out, /problem\(s\)/);
});

test("a complete saas-platform env passes with exit 0", () => {
  const { status, out } = run("saas-platform", VALID_PLATFORM_ENV);
  assert.equal(status, 0, out);
  assert.match(out, /no blocking problems/);
  // Optional email group absent is a warning, not a failure.
  assert.match(out, /not configured/);
});

test("placeholder values and NEXT_PUBLIC_ secret leaks block the deploy", () => {
  const content = [
    "NEXT_PUBLIC_SUPABASE_URL=changeme",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY=anon-key-payload-0123456789abcdefghijklmnop",
    "SUPABASE_SERVICE_ROLE_KEY=service-role-key-0123456789abcdefghij",
    "NEXT_PUBLIC_PLATFORM_URL=https://platform.test",
    "NEXT_PUBLIC_ERP_URL=https://erp.test",
    "NEXT_PUBLIC_PLATFORM_SECRET=super-secret-value-for-browser-leak-check",
    "",
  ].join("\n");
  const { status, out } = run("saas-platform", content);
  assert.equal(status, 1);
  assert.match(out, /NEXT_PUBLIC_SUPABASE_URL is missing or still a placeholder/);
  assert.match(out, /NEXT_PUBLIC_PLATFORM_SECRET is exposed to browsers/);
});
