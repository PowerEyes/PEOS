import { MODULE_REGISTRY } from "@poweros/settings";

/**
 * Phase 3 module routing.
 *
 * `module.<key>` settings are the authority. The registry is the single source
 * for the canonical key list; the path table below is intentionally conservative:
 * only routes that map to a business module are gated. Settings, platform and
 * authentication routes stay reachable so an owner/admin can always re-enable a
 * module that was disabled by mistake.
 */

const EXEMPT_PREFIXES = [
  "/settings",
  "/platform",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/auth",
  "/onboarding",
  "/d/",
  "/api/auth",
  "/api/settings",
] as const;

/** Static path → module overrides. More specific than the registry `route`. */
const PATH_MODULE: ReadonlyArray<{ prefix: string; module: string }> = [
  { prefix: "/web-orders", module: "sales" },
  { prefix: "/sales", module: "sales" },
  { prefix: "/stock-audits", module: "inventory" },
  { prefix: "/stock-adjustments", module: "inventory" },
  { prefix: "/opening-stock", module: "inventory" },
  { prefix: "/transfers", module: "inventory" },
  { prefix: "/inventory", module: "inventory" },
  { prefix: "/purchase-invoices", module: "purchases" },
  { prefix: "/suppliers", module: "purchases" },
  { prefix: "/purchases", module: "purchases" },
  { prefix: "/repairs", module: "repairs" },
  { prefix: "/workshop", module: "workshop" },
  { prefix: "/accountant-export", module: "finance" },
  { prefix: "/bank-reconciliation", module: "finance" },
  { prefix: "/finance", module: "finance" },
  { prefix: "/payroll", module: "payroll" },
  { prefix: "/staff", module: "staff" },
  { prefix: "/loyalty", module: "crm" },
  { prefix: "/crm", module: "crm" },
  { prefix: "/inbox", module: "crm" },
  { prefix: "/consultations", module: "prescriptions" },
  { prefix: "/lpims", module: "prescriptions" },
  { prefix: "/prescriptions", module: "prescriptions" },
  { prefix: "/appointments", module: "appointments" },
  { prefix: "/customers", module: "customers" },
  { prefix: "/website", module: "website" },
  { prefix: "/company", module: "business" },
  { prefix: "/branches", module: "branches" },
  { prefix: "/reports", module: "sales" },
  { prefix: "/audit", module: "system" },
];

export function isModuleExemptPath(pathname: string): boolean {
  return EXEMPT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`) || (prefix.endsWith("/") && pathname.startsWith(prefix)),
  );
}

/**
 * Resolve the module that gates a pathname. Returns `null` for dashboard,
 * onboarding, subscription and other routes that are not business modules.
 */
export function moduleForPath(pathname: string): string | null {
  if (isModuleExemptPath(pathname)) return null;
  const path = pathname.replace(/\/+$/, "") || "/";
  const match = PATH_MODULE.find(({ prefix }) => path === prefix || path.startsWith(`${prefix}/`));
  if (match) return match.module;

  // Fall back to the registry's canonical route, longest first.
  const byRoute = [...MODULE_REGISTRY]
    .filter((entry): entry is typeof entry & { route: string } => Boolean(entry.route) && entry.route !== "/")
    .sort((a, b) => b.route.length - a.route.length)
    .find((entry) => path === entry.route || path.startsWith(`${entry.route}/`));
  return byRoute?.key ?? null;
}

/** Convert raw `module.*` rows from `org_settings` into a flag map. */
export function moduleFlagsFromRows(
  rows: ReadonlyArray<{ key: string; value: unknown }>,
  base: Record<string, boolean> = defaultModuleFlags(),
): Record<string, boolean> {
  const flags = { ...base };
  for (const row of rows) {
    if (!row.key.startsWith("module.")) continue;
    const moduleKey = row.key.slice("module.".length);
    if (!(moduleKey in flags)) continue;
    const value = row.value;
    if (value === false || value === "false") flags[moduleKey] = false;
    else if (value === true || value === "true") flags[moduleKey] = true;
  }
  return flags;
}

export function defaultModuleFlags(): Record<string, boolean> {
  return Object.fromEntries(MODULE_REGISTRY.map((entry) => [entry.key, true]));
}
