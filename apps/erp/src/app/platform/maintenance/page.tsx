import { supabaseAdmin } from "@/lib/supabase/admin";
import { requirePlatform } from "@/lib/platform-guard";
import { MaintenanceForm } from "./form";

export const dynamic = "force-dynamic";

const DEFAULT_MESSAGE = "PowerOS is currently undergoing maintenance. Please try again later.";

export default async function MaintenancePage() {
  await requirePlatform();
  const { data: rows } = await supabaseAdmin()
    .from("platform_settings")
    .select("key,value,updated_at")
    .in("key", ["maintenance_enabled", "maintenance_message", "maintenance_mode"]);
  const values = Object.fromEntries((rows ?? []).map((row: any) => [row.key, row]));
  const legacy = (values.maintenance_mode?.value ?? {}) as { enabled?: boolean; message?: string };
  const enabledValue = values.maintenance_enabled?.value;
  const enabled =
    typeof enabledValue === "boolean"
      ? enabledValue
      : enabledValue === "true" || Boolean(legacy.enabled);
  const messageValue = values.maintenance_message?.value;
  const message =
    typeof messageValue === "string"
      ? messageValue
      : typeof legacy.message === "string"
        ? legacy.message
        : DEFAULT_MESSAGE;
  const updatedAt =
    values.maintenance_enabled?.updated_at ?? values.maintenance_message?.updated_at ?? values.maintenance_mode?.updated_at ?? null;
  return (
    <MaintenanceForm
      enabled={enabled}
      message={message}
      updatedAt={updatedAt}
      persistedKeys={[Boolean(values.maintenance_enabled), Boolean(values.maintenance_message)]}
    />
  );
}
