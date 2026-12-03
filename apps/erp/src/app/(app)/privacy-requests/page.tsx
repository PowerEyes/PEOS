import { supabaseServer } from "@/lib/supabase/server";
import { PrivacyView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const { data: rows } = await sb.from("privacy_requests").select("*, customers(full_name)").order("created_at", { ascending: false }).limit(100);
  return <PrivacyView rows={(rows ?? []) as any[]} />;
}
