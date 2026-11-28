import { SettingError } from "@poweros/settings";
import { getModuleFlags } from "./module-flags";

/**
 * Server-action guard. Middleware handles normal route traffic; this is the
 * defence-in-depth check for direct action invocation.
 */
export async function assertModuleEnabled(moduleKey: string): Promise<void> {
  const flags = await getModuleFlags();
  if (flags[moduleKey] === false) {
    throw new SettingError("DISABLED_MODULE", `Module is disabled: ${moduleKey}`, `module.${moduleKey}`);
  }
}

export async function withModuleGuard<T>(moduleKey: string, fn: () => Promise<T>): Promise<T> {
  await assertModuleEnabled(moduleKey);
  return fn();
}

/** Action-friendly guard with the same `{ error }` shape as `subscriptionGate()`. */
export async function moduleGate(moduleKey: string): Promise<{ error: string } | null> {
  const flags = await getModuleFlags();
  return flags[moduleKey] === false ? { error: `The ${moduleKey} module is disabled.` } : null;
}
