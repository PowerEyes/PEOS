import { getScopeCtx } from "@/lib/branch-scope";
import { supabaseServer } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings";
import { FinanceView } from "./view";
export default async function Page() {
  const sb = supabaseServer();
  const { only, scope } = await getScopeCtx(); const settings = await getSettings();
  const now = new Date(); const y = now.getFullYear(); const m = now.getMonth();
  const monthStart = new Date(y, m, 1).toISOString().slice(0, 10);
  const monthEnd = new Date(y, m + 1, 1).toISOString().slice(0, 10);
  const todayStart = new Date(y, m, now.getDate()).toISOString().slice(0, 10);
  const [{ data: salesMonth }, { data: salesToday }, { data: outstanding }, { data: expenses }, { data: purchasesMonth }, { data: branches }, { data: days30 }, { data: creditNotes }, { data: gstPeriods }, { data: cashbookMonth }] = await Promise.all([
    only(sb.from("sales").select("grand_total, cgst_total, sgst_total, igst_total, taxable_total")).eq("kind","order").neq("status","cancelled").gte("created_at",monthStart).lt("created_at",monthEnd),
    only(sb.from("sales").select("grand_total")).eq("kind","order").neq("status","cancelled").gte("created_at",todayStart),
    only(sb.from("sales").select("id, code, grand_total, paid_total, created_at, customers!sales_customer_id_fkey(full_name)")).eq("kind","order").neq("status","cancelled").eq("payment_status","unpaid").order("created_at",{ascending:false}).limit(50),
    only(sb.from("expenses").select("*")).gte("expense_date",monthStart).lt("expense_date",monthEnd).order("expense_date",{ascending:false}),
    only(sb.from("purchase_invoices").select("cgst_total, sgst_total, igst_total")).gte("invoice_date",monthStart).lt("invoice_date",monthEnd),
    sb.from("branches").select("id,name").eq("is_active",true).order("name"),
    only(sb.from("sales").select("created_at, grand_total")).eq("kind","order").neq("status","cancelled").gte("created_at", new Date(Date.now()-30*86400000).toISOString()).order("created_at"),
    only(sb.from("credit_notes").select("*, credit_note_lines(*), customers(full_name)")).order("created_at",{ascending:false}).limit(50),
    sb.from("gst_periods").select("*").order("period_year",{ascending:false}).order("period_month",{ascending:false}).limit(24),
    only(sb.from("cashbook").select("direction, method, amount")).gte("occurred_on",monthStart).lt("occurred_on",monthEnd)]);
  // Order pipeline: where open orders are stuck. Derived from the order-state view (payment / production / hand-over).
  const { data: openStates } = await only(sb.from("sale_order_states").select("payment_state, production_state, fulfilment_state, grand_total, paid_total")).neq("fulfilment_state", "fulfilled").neq("fulfilment_state", "cancelled").limit(3000);
  const due = (r: any) => Math.max(0, Number(r.grand_total) - Number(r.paid_total || 0));
  const pipeline = (() => { const rows = (openStates ?? []) as any[]; const sum = (f: (r: any) => boolean) => { const x = rows.filter(f); return { n: x.length, due: x.reduce((a, r) => a + due(r), 0) }; };
    return { readyUnpaid: sum((r) => r.fulfilment_state === "ready_for_handover" && r.payment_state !== "paid"), readyPaid: sum((r) => r.fulfilment_state === "ready_for_handover" && r.payment_state === "paid"), awaitingLens: sum((r) => r.production_state === "awaiting_lens"), inProduction: sum((r) => r.production_state === "in_workshop" || r.production_state === "in_qc"), partPaid: sum((r) => r.payment_state === "partial") }; })();
  return <FinanceView pipeline={pipeline} settings={settings} salesMonth={salesMonth??[]} salesToday={salesToday??[]} outstanding={outstanding??[]} expenses={expenses??[]} purchasesMonth={purchasesMonth??[]} branches={branches??[]} days30={days30??[]} creditNotes={creditNotes??[]} gstPeriods={gstPeriods??[]} cashbookMonth={cashbookMonth??[]} />;
}
