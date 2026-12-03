import { supabaseServer } from "@/lib/supabase/server";
import { OffersManager } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const { data } = await supabaseServer().from("offers").select("*").order("display_order").order("created_at", { ascending: false });
  return <OffersManager rows={data ?? []} />;
}
