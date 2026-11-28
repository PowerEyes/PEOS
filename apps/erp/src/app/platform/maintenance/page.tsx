import { supabaseAdmin } from "@/lib/supabase/admin";
import { requirePlatform } from "@/lib/platform-guard";
import { MaintenanceForm } from "./form";

export const dynamic = "force-dynamic";

const DEFAULT_MESSAGE = "PowerOS is currently undergoing maintenance. Please try again later.";

export default async function MaintenancePage() {
  await requirePlatform();
  const { data } = await supabaseAdmin()
    .from("platform_settings")
    .select("value,updated_at")
    .eq("key", "maintenance_mode")
    .maybeSingle();
  const v = (data?.value ?? {}) as { enabled?: boolean; message?: string };
  return (
    <MaintenanceForm
      enabled={Boolean(v.enabled)}
      message={typeof v.message === "string" ? v.message : DEFAULT_MESSAGE}
      updatedAt={data?.updated_at ?? null}
    />
  );
}
