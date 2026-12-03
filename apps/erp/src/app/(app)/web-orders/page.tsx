import { OrderStatePills } from "@/components/OrderStatePills";
import { supabaseServer } from "@/lib/supabase/server";
import { getScopeCtx } from "@/lib/branch-scope";
import { inr } from "@poweros/business-rules";
import { ActBtn } from "@/components/ActBtn";
import { advanceWebOrder } from "./actions";

export const dynamic = "force-dynamic";
const COLS = [["lab_pending", "New / lab pending", "in_workshop", "Start workshop"], ["in_workshop", "In workshop", "qc", "Send to QC"], ["qc", "Quality check", "ready", "Mark ready"], ["ready", "Ready for dispatch / pickup", "delivered", "Mark delivered"]] as const;
export default async function WebOrders() {
  const sb = supabaseServer(), { only } = await getScopeCtx();
  // The website marks the channel on the sale itself. Deriving this from
  // online_payments used to hide pay-at-store orders (and used to be blocked
  // by RLS for staff, who have no policy to read payment receipts).
  const { data } = await only(
    sb.from("sales")
      .select("id,code,status,grand_total,payment_status,created_at,notes,needs_lab,branch_id,customers(full_name,phone)")
      .eq("channel", "storefront")
      .in("status", ["lab_pending", "in_workshop", "qc", "ready"])
      .order("created_at"),
  );
  const ids = (data ?? []).map((o: any) => o.id);
  const { data: sts } = ids.length ? await sb.from("sale_order_states").select("sale_id, payment_state, production_state, fulfilment_state").in("sale_id", ids) : { data: [] as any[] };
  const stMap = new Map((sts ?? []).map((x: any) => [x.sale_id, x]));
  const { data: brs } = await sb.from("branches").select("id,name"); const bn = (id: string) => brs?.find((b: any) => b.id === id)?.name ?? "";
  return (<div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
    <div><h1 className="font-display text-2xl font-semibold">Website orders</h1><p className="text-sm text-slate-500">Online and pay-at-store orders still to be fulfilled. Delivered orders leave this queue.</p></div>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{COLS.map(([st, title, next, btn]) => { const list = (data ?? []).filter((o: any) => o.status === st);
      return (<section key={st} className="card space-y-2 p-3"><h2 className="text-sm font-semibold">{title} <span className="text-xs text-slate-400">{list.length}</span></h2>
        {!list.length && <p className="text-xs text-slate-400">Nothing here.</p>}
        {list.map((o: any) => (<div key={o.id} className={`space-y-1 rounded-lg border p-2 text-sm ${/PAYMENT MISMATCH/.test(o.notes ?? "") ? "border-rose-300 bg-rose-50" : ""}`}>
          <div className="flex justify-between"><b>{o.code}</b><span>{inr(Math.round(Number(o.grand_total)))}</span></div>
          <p className="text-xs text-slate-500">{o.customers?.full_name ?? "Customer"}{o.customers?.phone ? ` · ${o.customers.phone}` : ""} · {bn(o.branch_id)}{o.payment_status === "unpaid" ? " · Pay at store" : o.payment_status === "paid" ? " · Paid online" : ` · ${o.payment_status}`}</p>
          <OrderStatePills st={stMap.get(o.id)} />
          {/PAYMENT MISMATCH/.test(o.notes ?? "") && <p className="text-xs font-medium text-rose-700">Payment mismatch — verify before dispatch</p>}
          <div className="flex justify-end"><ActBtn action={advanceWebOrder.bind(null, o.id, next)} label={btn} /></div></div>))}</section>); })}</div>
  </div>);
}
