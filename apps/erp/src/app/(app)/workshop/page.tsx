import { getScopeCtx } from "@/lib/branch-scope";
import { supabaseServer } from "@/lib/supabase/server";
import { WorkshopView } from "./view";
export default async function Page() {
  const { only } = await getScopeCtx();
  const { data } = await only(supabaseServer().from("lab_orders").select("*, customers!lab_orders_customer_id_fkey(full_name, phone, whatsapp, vision_id), sales(code, grand_total, paid_total)"))
    .not("status", "in", "(delivered,cancelled)").order("due_date", { ascending: true }).limit(500);
  // Payment / production / hand-over state of the parent order, so staff see "balance due" before a job reaches the counter.
  const saleIds = Array.from(new Set((data ?? []).map((l: any) => l.sale_id).filter(Boolean)));
  const { data: sts } = saleIds.length ? await supabaseServer().from("sale_order_states").select("sale_id, payment_state, production_state, fulfilment_state").in("sale_id", saleIds as string[]) : { data: [] as any[] };
  const stMap = new Map((sts ?? []).map((x: any) => [x.sale_id, x]));
  const labs = (data ?? []).map((l: any) => ({ ...l, order_state: stMap.get(l.sale_id) ?? null }));
  return <WorkshopView labs={labs as any} />;
}
