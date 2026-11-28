import { createClient } from "@supabase/supabase-js";

export type PlatformFlag = "demo_enabled" | "signup_enabled";

/**
 * Platform-wide feature switch from platform_settings. A missing row or absent
 * configuration means enabled, so a fresh install does not silently disable
 * demo/signup. Explicit false/"false" disables.
 */
export async function isPlatformFlagEnabled(flag: PlatformFlag): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return true;
  try {
    const sb = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data, error } = await sb.from("platform_settings").select("value").eq("key", flag).maybeSingle();
    if (error || !data) return true;
    const value = (data as { value?: unknown }).value;
    return !(value === false || value === "false" || value === '"false"');
  } catch {
    return true;
  }
}
