import { supabaseServer } from "@/lib/supabase/server";
import { getScopeCtx } from "@/lib/branch-scope";
import { inr } from "@poweros/business-rules";
import { ModuleKpiGrid, KPIIcons, type ModuleKpi } from "@/components/ModuleKpiGrid";

// Header KPI strip for list pages. Every figure is a head-count or a small
// sum read through the caller's RLS (org + branch scope), so numbers always
// match what the person is allowed to see. A failed query shows "—", never 0.
export type KpiKind = "customers" | "prescriptions" | "appointments" | "repairs" | "expenses" | "suppliers" | "inventory" | "sales";

const day = (offset = 0) => new Date(Date.now() + offset * 86400000 + 19800000).toISOString().slice(0, 10); // IST date

export async function PageKpis({ kind, className = "mb-5" }: { kind: KpiKind; className?: string }) {
  const sb = supabaseServer();
  const { only } = await getScopeCtx();
  const cnt = async (q: any): Promise<number | string> => { const { count, error } = await q; return error ? "—" : count ?? 0; };
  const head = (t: string) => sb.from(t).select("id", { count: "exact", head: true });
  const sum = async (q: any, col: string): Promise<number | null> => { const { data, error } = await q.limit(5000); return error ? null : (data ?? []).reduce((a: number, r: any) => a + Number(r[col] || 0), 0); };
  const money = (v: number | null) => (v == null ? "—" : inr(v));
  const today = day(), monthStart = today.slice(0, 8) + "01", ago30 = day(-30);
  let items: ModuleKpi[] = [];

  if (kind === "customers") {
    const [total, fresh, optin, noRx] = await Promise.all([
      cnt(only(head("customers"))), cnt(only(head("customers")).gte("created_at", ago30)),
      cnt(only(head("customers")).eq("whatsapp_opt_in", true)), cnt(only(head("customers")).gte("created_at", monthStart)),
    ]);
    items = [
      { label: "Total customers", value: total, icon: KPIIcons.users },
      { label: "New in 30 days", value: fresh, tone: "info", icon: KPIIcons.trend },
      { label: "New this month", value: noRx, icon: KPIIcons.clock },
      { label: "WhatsApp marketing opt-in", value: optin, tone: "success", detail: "Can receive offers", icon: KPIIcons.check },
    ];
  } else if (kind === "prescriptions") {
    const [total, recent, soon, expired] = await Promise.all([
      cnt(only(head("prescriptions"))), cnt(only(head("prescriptions")).gte("rx_date", ago30)),
      cnt(only(head("prescriptions")).gte("valid_till", today).lte("valid_till", day(30))), cnt(only(head("prescriptions")).lt("valid_till", today)),
    ]);
    items = [
      { label: "Total prescriptions", value: total, icon: KPIIcons.package },
      { label: "Issued in 30 days", value: recent, tone: "info", icon: KPIIcons.trend },
      { label: "Expiring in 30 days", value: soon, tone: "warning", detail: "Good recall list", icon: KPIIcons.clock },
      { label: "Expired", value: expired, tone: "danger", icon: KPIIcons.warning },
    ];
  } else if (kind === "appointments") {
    const [t, week, month, tests] = await Promise.all([
      cnt(only(head("appointments")).eq("appt_date", today)), cnt(only(head("appointments")).gt("appt_date", today).lte("appt_date", day(7))),
      cnt(only(head("appointments")).gte("appt_date", monthStart)), cnt(only(head("appointments")).gte("appt_date", monthStart).eq("appt_type", "Eye Test")),
    ]);
    items = [
      { label: "Today", value: t, tone: "info", icon: KPIIcons.clock },
      { label: "Next 7 days", value: week, icon: KPIIcons.trend },
      { label: "This month", value: month, icon: KPIIcons.users },
      { label: "Eye tests this month", value: tests, tone: "success", icon: KPIIcons.check },
    ];
  } else if (kind === "repairs") {
    const [pending, prog, ready, overdue] = await Promise.all([
      cnt(only(head("repairs")).eq("status", "pending")), cnt(only(head("repairs")).eq("status", "in_progress")),
      cnt(only(head("repairs")).eq("status", "ready")), cnt(only(head("repairs")).in("status", ["pending", "in_progress"]).lt("due_date", today)),
    ]);
    items = [
      { label: "Pending", value: pending, tone: "warning", icon: KPIIcons.clock },
      { label: "In progress", value: prog, tone: "info", icon: KPIIcons.trend },
      { label: "Ready to collect", value: ready, tone: "success", icon: KPIIcons.check },
      { label: "Overdue", value: overdue, tone: "danger", icon: KPIIcons.warning },
    ];
  } else if (kind === "expenses") {
    const [todaySum, monthSum, monthN] = await Promise.all([
      sum(only(sb.from("expenses").select("amount")).eq("expense_date", today), "amount"),
      sum(only(sb.from("expenses").select("amount")).gte("expense_date", monthStart), "amount"),
      cnt(only(head("expenses")).gte("expense_date", monthStart)),
    ]);
    const days = Number(today.slice(8)) || 1;
    items = [
      { label: "Spent today", value: money(todaySum), icon: KPIIcons.money },
      { label: "Spent this month", value: money(monthSum), tone: "warning", icon: KPIIcons.money },
      { label: "Entries this month", value: monthN, icon: KPIIcons.package },
      { label: "Daily average (month)", value: money(monthSum == null ? null : monthSum / days), icon: KPIIcons.trend },
    ];
  } else if (kind === "suppliers") {
    const [total, gst] = await Promise.all([cnt(head("suppliers")), cnt(head("suppliers").not("gstin", "is", null))]);
    items = [
      { label: "Suppliers", value: total, icon: KPIIcons.users },
      { label: "With GSTIN", value: gst, tone: "success", detail: "Input-credit ready", icon: KPIIcons.check },
      { label: "Without GSTIN", value: typeof total === "number" && typeof gst === "number" ? total - gst : "—", tone: "warning", icon: KPIIcons.warning },
    ];
  } else if (kind === "inventory") {
    const [active, frames, lenses, draft] = await Promise.all([
      cnt(head("products").eq("status", "active")), cnt(head("products").eq("status", "active").eq("kind", "frame")),
      cnt(head("products").eq("status", "active").eq("kind", "contact_lens")), cnt(head("products").neq("status", "active")),
    ]);
    items = [
      { label: "Active products", value: active, icon: KPIIcons.package },
      { label: "Frames", value: frames, tone: "info", icon: KPIIcons.package },
      { label: "Contact lenses", value: lenses, icon: KPIIcons.package },
      { label: "Inactive / draft", value: draft, tone: "warning", icon: KPIIcons.warning },
    ];
  } else if (kind === "sales") {
    const [todayN, todayV, monthV, due, quotes] = await Promise.all([
      cnt(only(head("sales")).eq("kind", "order").gte("created_at", today)),
      sum(only(sb.from("sales").select("grand_total")).eq("kind", "order").gte("created_at", today), "grand_total"),
      sum(only(sb.from("sales").select("grand_total")).eq("kind", "order").gte("created_at", monthStart), "grand_total"),
      sum(only(sb.from("sales").select("grand_total, paid_total")).eq("kind", "order").neq("payment_status", "paid").neq("status", "cancelled"), "grand_total").then(async (g) =>
        g == null ? null : g - ((await sum(only(sb.from("sales").select("paid_total")).eq("kind", "order").neq("payment_status", "paid").neq("status", "cancelled"), "paid_total")) ?? 0)),
      cnt(only(head("sales")).eq("kind", "quotation").in("status", ["draft", "sent"])),
    ]);
    items = [
      { label: "Orders today", value: todayN, detail: money(todayV), icon: KPIIcons.trend, tone: "info" },
      { label: "Sales this month", value: money(monthV), tone: "success", icon: KPIIcons.money },
      { label: "Balance to collect", value: money(due), tone: "warning", icon: KPIIcons.clock },
      { label: "Open quotations", value: quotes, icon: KPIIcons.package },
    ];
  }
  return <ModuleKpiGrid items={items} className={className} />;
}
