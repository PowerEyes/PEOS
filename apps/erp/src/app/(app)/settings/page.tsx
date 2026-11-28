import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings";
import { getSettingsSnapshot } from "@/lib/settings-catalog";
import { loadPendingRequests, loadSettingsHistory, mapHistoryRows, mapRequestRows } from "./history-data";
import { SettingsPage } from "./view";

export default async function Page({searchParams}:{searchParams?:{section?:string}}) {
  const sb = supabaseServer();
  const [settings, { data: branches }, { data: org }, { data: loyalty }, { data: templates }, { data: { user } }] = await Promise.all([
    getSettings(),
    sb.from("branches").select("id,org_id,code,name,address,phone,email,udyam_no,is_active,image_path,image_alt,map_embed,legal_name,gstin,timezone,opening_hours,invoice_terms,is_default_pickup").order("name"),
    sb.from("organizations").select("id,name,legal_name,business_email,business_phone,billing_address,timezone,currency,financial_year_start_month").limit(1).maybeSingle(),
    sb.from("loyalty_rules").select("*").maybeSingle(),
    sb.from("message_templates").select("*").order("sort_order"),
    sb.auth.getUser(),
  ]);
  if (!user) redirect("/login");
  const [{ data: profile }, { data: profiles }, historyRows, pendingRows, snapshot] = await Promise.all([
    sb.from("profiles").select("role_key").eq("id", user.id).single(),
    sb.from("profiles").select("id,full_name").limit(500),
    loadSettingsHistory(sb),
    loadPendingRequests(sb),
    getSettingsSnapshot({ allowedSources: ["org_settings", "storage"] }),
  ]);
  const actorNames = Object.fromEntries(
    (profiles ?? []).map((p: any) => [String(p.id), p.full_name || String(p.id).slice(0, 8)]),
  );
  const audit = mapHistoryRows(historyRows, snapshot.definitions, actorNames);
  const pendingRequests = mapRequestRows(pendingRows, snapshot.definitions, actorNames);
  return (
    <SettingsPage
      settings={settings}
      orgName={org?.name ?? ""}
      organization={org ?? null}
      branches={branches ?? []}
      loyalty={loyalty ?? null}
      templates={templates ?? []}
      audit={audit}
      pendingRequests={pendingRequests}
      role={profile?.role_key ?? "staff"}
      initialSection={searchParams?.section ?? "business"}
    />
  );
}
