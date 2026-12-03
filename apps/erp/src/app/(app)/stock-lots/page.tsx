import { supabaseServer } from "@/lib/supabase/server";
import { LotsView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const [{ data: branches }, { data: products }, { data: lots }] = await Promise.all([
    sb.from("branches").select("id, name").order("name"),
    sb.from("products").select("id, model, sku, kind").in("kind", ["contact_lens", "accessory"]).order("model").limit(500),
    sb.from("stock_lots").select("*, products(model, sku), branches(name)").order("expiry_date", { nullsFirst: false }).limit(300),
  ]);
  return <LotsView branches={branches ?? []} products={(products ?? []) as any[]} lots={(lots ?? []) as any[]} />;
}
