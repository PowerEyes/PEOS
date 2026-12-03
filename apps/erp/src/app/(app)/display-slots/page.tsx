import { supabaseServer } from "@/lib/supabase/server";
import { SlotsView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const [{ data: branches }, { data: products }, { data: slots }, { data: asg }] = await Promise.all([
    sb.from("branches").select("id, name").order("name"),
    sb.from("products").select("id, model, sku").in("kind", ["frame", "sunglass"]).order("model").limit(500),
    sb.from("display_slots").select("id, branch_id, code").eq("active", true).order("code").limit(500),
    sb.from("display_assignments").select("id, slot_id, unit_ref, products(model)").is("released_at", null),
  ]);
  return <SlotsView branches={branches ?? []} products={(products ?? []) as any[]} slots={(slots ?? []) as any[]} assignments={(asg ?? []) as any[]} />;
}
