import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultModuleFlags,
  isModuleExemptPath,
  moduleFlagsFromRows,
  moduleForPath,
} from "../src/lib/module-routes.ts";

test("settings, platform, auth and onboarding routes are always exempt", () => {
  for (const path of [
    "/settings",
    "/settings/modules",
    "/platform",
    "/platform/security",
    "/login",
    "/forgot-password",
    "/reset-password",
    "/auth/reset",
    "/onboarding",
    "/api/auth/callback",
    "/api/settings/integration-health",
    "/d/token",
  ]) {
    assert.equal(isModuleExemptPath(path), true, path);
    assert.equal(moduleForPath(path), null, path);
  }
});

test("business paths resolve to their gating module", () => {
  const cases = [
    ["/sales/pos", "sales"],
    ["/web-orders", "sales"],
    ["/stock-audits", "inventory"],
    ["/purchase-invoices", "purchases"],
    ["/repairs", "repairs"],
    ["/finance/gstr1", "finance"],
    ["/staff/attendance", "staff"],
    ["/payroll", "payroll"],
    ["/crm", "crm"],
    ["/prescriptions", "prescriptions"],
    ["/appointments", "appointments"],
    ["/customers", "customers"],
    ["/website/pages", "website"],
    ["/company", "business"],
    ["/branches", "branches"],
  ];
  for (const [path, module] of cases) {
    assert.equal(moduleForPath(path), module, path);
  }
});

test("module flags default to enabled and unknown keys are ignored", () => {
  const flags = defaultModuleFlags();
  assert.equal(flags.sales, true);
  assert.equal(flags.inventory, true);
  const withUnknown = moduleFlagsFromRows([{ key: "module.not_a_module", value: false }]);
  assert.equal(withUnknown.not_a_module, undefined);
  assert.equal(withUnknown.sales, true);
});

test("explicit false disables; missing rows fail open; true re-enables", () => {
  let flags = moduleFlagsFromRows([
    { key: "module.sales", value: false },
    { key: "module.inventory", value: "false" },
  ]);
  assert.equal(flags.sales, false);
  assert.equal(flags.inventory, false);
  assert.equal(flags.purchases, true);

  flags = moduleFlagsFromRows([
    { key: "module.sales", value: true },
    { key: "module.inventory", value: "true" },
  ], flags);
  assert.equal(flags.sales, true);
  assert.equal(flags.inventory, true);
});
