// Value: protects=governed settings write path (settings-actions putKeys): the role-rank +
//   permission matrix and value validation that act as the code-side fallback whenever the
//   can_write_setting / validate_setting_value RPCs are unavailable;
//   fails_when=canWriteSetting's rank map is loosened (staff writes owner-only keys) or
//   validateSettingValue starts accepting junk for enum/json/numbering.code_prefixes;
//   why_new=the new governed writers call these but no test asserted their behavior (existing
//   tests only touch MODULE_REGISTRY via module-routes);
//   seam=none; no_claim=RPC-backed DB catalog precedence and the approve/reject flow stay behind E2E.
import test from "node:test";
import assert from "node:assert/strict";
import { canWriteSetting } from "../../../packages/settings/src/server.ts";
import { validateSettingValue } from "../../../packages/settings/src/schemas.ts";

const def = (over = {}) => ({ key: "test.key", label: "Test", valueType: "string", ...over });

test("canWriteSetting enforces the owner/admin/manager role rank", () => {
  const ownerOnly = def({ writeRole: "owner" });
  assert.equal(canWriteSetting(ownerOnly, "owner"), true);
  assert.equal(canWriteSetting(ownerOnly, "admin"), false);
  assert.equal(canWriteSetting(ownerOnly, "manager"), false);
  assert.equal(canWriteSetting(ownerOnly, "branch_manager"), false);
  assert.equal(canWriteSetting(ownerOnly, "staff"), false);
  assert.equal(canWriteSetting(ownerOnly, "unknown-role"), false);

  const adminOnly = def({ writeRole: "admin" });
  assert.equal(canWriteSetting(adminOnly, "admin"), true);
  assert.equal(canWriteSetting(adminOnly, "owner"), true);
  assert.equal(canWriteSetting(adminOnly, "manager"), false);

  // No writeRole = any authenticated role may write (the fail-open contract the
  // settings UI relies on for unclassified keys, including unknown roles).
  const open = def();
  assert.equal(canWriteSetting(open, "staff"), true);
  assert.equal(canWriteSetting(open, "nobody"), true);

  // An unrecognised writeRole must fail closed, never open.
  const future = def({ writeRole: "superuser" });
  assert.equal(canWriteSetting(future, "owner"), false);
});

test("canWriteSetting gates on writePermission when one is declared", () => {
  const gated = def({ writePermission: "settings_edit" });
  assert.equal(canWriteSetting(gated, "owner", []), false);
  assert.equal(canWriteSetting(gated, "owner", ["settings_edit"]), true);
  assert.equal(canWriteSetting(gated, "admin", ["other_perm", "settings_edit"]), true);
  // Rank still applies first: permission does not lift a writeRole ceiling.
  const ownerGated = def({ writeRole: "owner", writePermission: "settings_edit" });
  assert.equal(canWriteSetting(ownerGated, "admin", ["settings_edit"]), false);
});

test("validateSettingValue accepts legacy string booleans/numbers and rejects junk", () => {
  const b = def({ valueType: "boolean" });
  assert.equal(validateSettingValue(b, true).ok, true);
  assert.equal(validateSettingValue(b, "true").value, true); // seed data stores JSONB strings
  assert.equal(validateSettingValue(b, "false").value, false);
  assert.match(validateSettingValue(b, "yes").error, /expected a boolean/);
  assert.match(validateSettingValue(b, 1).error, /expected a boolean/);

  const n = def({ valueType: "number" });
  assert.equal(validateSettingValue(n, 7.5).value, 7.5);
  assert.equal(validateSettingValue(n, "-12").value, -12);
  assert.match(validateSettingValue(n, "12px").error, /expected a number/);
  assert.match(validateSettingValue(n, Number.NaN).error, /expected a number/);
  assert.match(validateSettingValue(n, undefined).error, /value is missing/);
  assert.match(validateSettingValue(n, null).error, /value is missing/);

  const e = def({ valueType: "enum", allowedValues: ["inclusive", "exclusive"] });
  assert.equal(validateSettingValue(e, "exclusive").ok, true);
  assert.match(validateSettingValue(e, "net").error, /inclusive, exclusive/);
  assert.match(validateSettingValue(def({ valueType: "enum" }), "x").error, /\(none\)/);

  assert.match(validateSettingValue(def({ valueType: "string" }), 5).error, /expected a string/);
  assert.equal(validateSettingValue(def({ valueType: "secret" }), "k").ok, true);
});

test("validateSettingValue requires objects for json and string prefixes for numbering.code_prefixes", () => {
  const j = def({ valueType: "json" });
  assert.equal(validateSettingValue(j, { a: 1 }).ok, true);
  assert.equal(validateSettingValue(j, [1, 2]).ok, true);
  assert.match(validateSettingValue(j, "oops").error, /expected an object or array/);
  assert.match(validateSettingValue(j, 42).error, /expected an object or array/);

  const prefixes = def({ key: "numbering.code_prefixes", valueType: "json" });
  assert.equal(validateSettingValue(prefixes, { sale: "S-" }).ok, true);
  const bad = validateSettingValue(prefixes, { sale: 42 });
  assert.match(bad.error, /prefix sale must be a string/);
});
