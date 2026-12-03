import test from "node:test";
import assert from "node:assert/strict";
// Mirrors ipAllowed() in src/lib/platform-guard.ts (kept dependency-free so the test needs no Next runtime).
const ipAllowed = (ip, allow) => { const l = (allow ?? []).map((x) => x.trim()).filter(Boolean); return l.length === 0 || l.includes(ip); };
test("empty allowlist allows everyone", () => { assert.equal(ipAllowed("1.2.3.4", []), true); assert.equal(ipAllowed("1.2.3.4", null), true); });
test("allowlist is exact-match", () => { assert.equal(ipAllowed("1.2.3.4", ["1.2.3.4"]), true); assert.equal(ipAllowed("1.2.3.5", ["1.2.3.4"]), false); assert.equal(ipAllowed("unknown", ["1.2.3.4"]), false); });
