import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const src = readFileSync(new URL("../../../packages/business-rules/src/help-articles.ts", import.meta.url), "utf8");
test("every app copy of the help articles is in sync", () => { execFileSync("node", ["scripts/sync-help.mjs", "--check"], { cwd: new URL("../../../", import.meta.url) }); });
test("article slugs are unique and kebab-case", () => {
  const slugs = [...src.matchAll(/slug: "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(slugs.length >= 10);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const s of slugs) assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});
test("every article category is a declared category", () => {
  const cats = [...src.matchAll(/HELP_CATEGORIES = \[([^\]]+)\]/g)][0][1].match(/"([^"]+)"/g).map((c) => c.replace(/"/g, ""));
  for (const m of src.matchAll(/category: "([^"]+)"/g)) assert.ok(cats.includes(m[1]), m[1]);
});
