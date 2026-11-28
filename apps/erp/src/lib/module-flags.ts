import { MODULE_REGISTRY } from "@poweros/settings";
import { getSettingsSnapshot } from "./settings-catalog";
import { defaultModuleFlags, moduleFlagsFromRows } from "./module-routes";

export type ModuleFlags = Record<string, boolean>;

/** All module flags for the current org/branch/user, fail-open only for unknown keys. */
export async function getModuleFlags(client?: any): Promise<ModuleFlags> {
  const snapshot = await getSettingsSnapshot({ client });
  const flags = defaultModuleFlags();
  for (const entry of MODULE_REGISTRY) {
    const key = `module.${entry.key}`;
    const resolution = snapshot.resolutions[key];
    if (resolution && resolution.value === false) flags[entry.key] = false;
  }
  return flags;
}

/** `moduleFlagsFromRows` is re-exported for middleware/list views that already hold rows. */
export { moduleFlagsFromRows, defaultModuleFlags };
