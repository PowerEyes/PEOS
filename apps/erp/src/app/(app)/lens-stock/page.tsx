import { supabaseServer } from "@/lib/supabase/server";
import { PowerView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const [{ data: branches }, { data: packages }, { data: products }, { data: grid }, { data: waiting }] = await Promise.all([
    sb.from("branches").select("id, name").order("name"),
    sb.from("lens_packages").select("id, name, code").order("name"),
    sb.from("products").select("id, model").eq("kind", "contact_lens").order("model").limit(300),
    sb.from("lens_power_stock").select("id, branch_id, lens_package_id, product_id, sph, cyl, axis, add_power, qty, reserved").limit(5000),
    sb.from("lab_power_shortfalls").select("lab_order_id, code, lens_desc, power_stock_state, od_sph, od_cyl, od_axis, od_add, os_sph, os_cyl, os_axis, os_add, branch_id").order("created_at").limit(100),
  ]);
  return <PowerView branches={branches ?? []} packages={packages ?? []} products={products ?? []} grid={(grid ?? []) as any[]} waiting={(waiting ?? []) as any[]} />;
}
