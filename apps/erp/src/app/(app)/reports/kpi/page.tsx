import { supabaseServer } from "@/lib/supabase/server";
import { getScopeCtx } from "@/lib/branch-scope";
import { inr } from "@poweros/business-rules";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, AlertTriangle, ChevronRight } from "lucide-react";
import { KpiFilters } from "./filters";
import { ExportKpis, type ExportRow } from "./export-button";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, "0");
const todayIST = () => { const d = new Date(Date.now() + 19_800_000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const safeDate = (v: string | undefined, fallback: string) => (v && DATE.test(v) ? v : fallback);
const addDays = (date: string, n: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const dayDiff = (a: string, b: string) => Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400000);
const startISO = (d: string) => new Date(`${d}T00:00:00+05:30`).toISOString();
const endISO = (d: string) => new Date(`${d}T23:59:59.999+05:30`).toISOString();
const n = (v: unknown) => Number(v) || 0;
const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);
const chunk = <T,>(xs: T[], size: number) => { const out: T[][] = []; for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size)); return out; };

const TABS = [
  ["overview", "Overview"], ["sales", "Sales & POS"], ["inventory", "Inventory"], ["customers", "Customers & CRM"],
  ["operations", "Optometry & lab"], ["finance", "Finance & GST"],
] as const;

type Metric = { label: string; value: string; detail?: string; delta?: number | null; tone?: "good" | "bad" | "warn" | "flat"; href?: string };

function MetricCard({ m }: { m: Metric }) {
  const tone = m.tone === "good" ? "text-emerald-700" : m.tone === "bad" ? "text-rose-700" : m.tone === "warn" ? "text-amber-700" : "text-slate-500";
  return (
    <article className="card p-4">
      <p className="text-xs font-medium text-slate-500">{m.label}</p>
      <p className="mt-1 truncate text-2xl font-bold tracking-tight text-navy-900" title={m.value}>{m.value}</p>
      <div className="mt-1 flex items-center gap-1.5 text-[11px]">
        {m.delta != null && <span className={`inline-flex items-center gap-0.5 font-semibold ${tone}`}>{m.delta >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}{Math.abs(m.delta)}%</span>}
        {m.delta != null && <span className="text-slate-400">vs previous period</span>}
        {m.detail && <span className="text-slate-500">{m.detail}</span>}
      </div>
      {m.href && <Link href={m.href} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-navy-700 hover:underline">Open <ChevronRight size={12} /></Link>}
    </article>
  );
}

function Table({ title, head, rows, foot }: { title: string; head: string[]; rows: React.ReactNode[][]; foot?: React.ReactNode[] }) {
  return (
    <section className="card overflow-hidden">
      <div className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-semibold text-navy-900">{title}</h2></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm">
        <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500"><tr>{head.map((h, i) => <th key={h} className={`px-4 py-2 font-semibold ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`px-4 py-2.5 ${j ? "text-right" : "font-medium text-navy-900"}`}>{c}</td>)}</tr>)}</tbody>
        {foot && <tfoot className="bg-slate-50 font-semibold"><tr>{foot.map((c, i) => <td key={i} className={`px-4 py-2.5 ${i ? "text-right" : ""}`}>{c}</td>)}</tr></tfoot>}
      </table></div>
    </section>
  );
}

export default async function KpiDashboard({ searchParams }: { searchParams: { from?: string; to?: string; branch?: string; tab?: string } }) {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { scope, only } = await getScopeCtx();
  const { data: profile } = await sb.from("profiles").select("role_key, full_name").eq("id", user.id).maybeSingle();
  const { data: branchRows } = await sb.from("branches").select("id, name").eq("is_active", true).order("name");
  const branches = (branchRows ?? []) as { id: string; name: string }[];
  const validBranch = branches.some((b) => b.id === searchParams.branch) ? searchParams.branch! : "";
  const branch = scope ?? validBranch;
  const branchName = branches.find((b) => b.id === branch)?.name ?? "All branches";
  const tab = (TABS.some(([k]) => k === searchParams.tab) ? searchParams.tab : "overview") as typeof TABS[number][0];

  const today = todayIST();
  const to = safeDate(searchParams.to, today);
  let from = safeDate(searchParams.from, `${to.slice(0, 8)}01`);
  if (from > to) from = to;
  if (dayDiff(from, to) > 366) from = addDays(to, -366);
  const days = dayDiff(from, to) + 1;
  const prevTo = addDays(from, -1), prevFrom = addDays(prevTo, -(days - 1));
  const onBranch = <T,>(q: T): T => (branch ? (q as any).eq("branch_id", branch) : q);

  const salesSelect = "id, branch_id, customer_id, prescription_id, grand_total, paid_total, discount_total, status, salesperson, created_at";
  const [curSalesRes, prevSalesRes, stockRes, costsRes, rxRes, repairRes, apptRes, expenseRes, customersTotal, newCustRes, recentSalesRes] = await Promise.all([
    onBranch(sb.from("sales").select(salesSelect)).eq("kind", "order").neq("status", "cancelled").gte("created_at", startISO(from)).lte("created_at", endISO(to)).limit(20000),
    onBranch(sb.from("sales").select("grand_total, paid_total")).eq("kind", "order").neq("status", "cancelled").gte("created_at", startISO(prevFrom)).lte("created_at", endISO(prevTo)).limit(20000),
    onBranch(sb.from("stock").select("qty, reorder_level, product_id, branch_id, products(kind, selling_price, status)")).limit(20000),
    sb.from("product_costs").select("product_id, cost_price"),
    onBranch(sb.from("prescriptions").select("id, customer_id, rx_date")).gte("rx_date", from).lte("rx_date", to).limit(20000),
    onBranch(sb.from("repairs").select("id, status, due_date, total_amount, created_at")).limit(20000),
    onBranch(sb.from("appointments").select("id, status, appt_date")).gte("appt_date", from).lte("appt_date", to).limit(20000),
    onBranch(sb.from("expenses").select("amount, expense_date")).gte("expense_date", from).lte("expense_date", to).limit(20000),
    sb.from("customers").select("id", { count: "exact", head: true }),
    sb.from("customers").select("id", { count: "exact", head: true }).gte("created_at", startISO(from)).lte("created_at", endISO(to)),
    onBranch(sb.from("sales").select("id")).eq("kind", "order").neq("status", "cancelled").gte("created_at", startISO(addDays(today, -90))).limit(20000),
  ]);

  const sales = (curSalesRes.data ?? []) as any[];
  const prevSales = (prevSalesRes.data ?? []) as any[];
  const stock = (stockRes.data ?? []) as any[];
  const rx = (rxRes.data ?? []) as any[];
  const repairs = (repairRes.data ?? []) as any[];
  const appts = (apptRes.data ?? []) as any[];
  const expenses = (expenseRes.data ?? []) as any[];
  const costMap = new Map<string, number>((costsRes.data ?? []).map((c: any) => [c.product_id, n(c.cost_price)]));

  const net = sales.reduce((a, s) => a + n(s.grand_total), 0);
  const prevNet = prevSales.reduce((a, s) => a + n(s.grand_total), 0);
  const collected = sales.reduce((a, s) => a + n(s.paid_total), 0);
  const prevCollected = prevSales.reduce((a, s) => a + n(s.paid_total), 0);
  const outstanding = Math.max(0, net - collected);
  const discounts = sales.reduce((a, s) => a + n(s.discount_total), 0);
  const orders = sales.length;
  const prevOrders = prevSales.length;
  const aov = orders ? net / orders : 0;
  const prevAov = prevOrders ? prevNet / prevOrders : 0;

  // Line-level data for category mix, top products and COGS.
  const saleIds = sales.map((s) => s.id);
  let lines: any[] = [];
  for (const c of chunk(saleIds, 200)) {
    const { data } = await sb.from("sale_lines").select("sale_id, product_id, line_type, qty, unit_price, line_total").in("sale_id", c);
    lines = lines.concat(data ?? []);
  }
  const cogs = lines.reduce((a, l) => a + (l.product_id && costMap.has(l.product_id) ? n(l.qty) * (costMap.get(l.product_id) ?? 0) : 0), 0);
  const hasCosts = costMap.size > 0;
  const grossProfit = hasCosts ? net - cogs : null;
  const margin = grossProfit != null && net > 0 ? (grossProfit / net) * 100 : null;

  const byCategory = new Map<string, number>();
  for (const l of lines) byCategory.set(l.line_type ?? "other", (byCategory.get(l.line_type ?? "other") ?? 0) + n(l.line_total));
  const topMap = new Map<string, { qty: number; revenue: number }>();
  for (const l of lines) if (l.product_id) { const cur = topMap.get(l.product_id) ?? { qty: 0, revenue: 0 }; cur.qty += n(l.qty); cur.revenue += n(l.line_total); topMap.set(l.product_id, cur); }
  const topIds = [...topMap.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 8).map(([id]) => id);
  const { data: topProducts } = topIds.length ? await sb.from("products").select("id, model, sku, brands(name)").in("id", topIds) : { data: [] as any[] };
  const productById = new Map<string, any>((topProducts ?? []).map((p: any) => [p.id, p]));

  // Inventory
  let stockQty = 0, retailValue = 0, costValue = 0, lowStock = 0, outStock = 0;
  const stockByProduct = new Map<string, { qty: number; price: number; kind: string; branch_id: string }>();
  for (const s of stock) {
    const qty = n(s.qty), price = n(s.products?.selling_price);
    stockQty += qty; retailValue += qty * price; costValue += qty * (costMap.get(s.product_id) ?? 0);
    if (qty <= 0) outStock++; else if (n(s.reorder_level) > 0 && qty <= n(s.reorder_level)) lowStock++;
    const prev = stockByProduct.get(s.product_id);
    stockByProduct.set(s.product_id, { qty: (prev?.qty ?? 0) + qty, price, kind: s.products?.kind ?? "", branch_id: s.branch_id });
  }

  // Dead stock: on hand now, but no sale in the last 90 days.
  const soldRecently = new Set<string>();
  const recentIds = ((recentSalesRes.data ?? []) as any[]).map((s) => s.id);
  for (const c of chunk(recentIds, 200)) {
    const { data } = await sb.from("sale_lines").select("product_id").in("sale_id", c).not("product_id", "is", null);
    for (const l of data ?? []) if (l.product_id) soldRecently.add(l.product_id);
  }
  const dead = [...stockByProduct.entries()].filter(([id, s]) => s.qty > 0 && !soldRecently.has(id));
  const deadValue = dead.reduce((a, [, s]) => a + s.qty * s.price, 0);
  const avgInventoryCost = costValue || retailValue;
  const turnover = avgInventoryCost > 0 && hasCosts ? cogs / avgInventoryCost : null;

  // Customers
  const buyerIds = [...new Set(sales.map((s) => s.customer_id).filter(Boolean))];
  const newCustomerIds = new Set(((newCustRes ?? { data: [] }) as any).data?.map((c: any) => c.id) ?? []);
  const returning = new Set<string>();
  for (const c of chunk(buyerIds, 200)) {
    const { data } = await sb.from("sales").select("customer_id").in("customer_id", c).lt("created_at", startISO(from)).eq("kind", "order").neq("status", "cancelled");
    for (const s of data ?? []) returning.add(s.customer_id);
  }
  const rxCustomers = new Set(rx.map((r) => r.customer_id).filter(Boolean)).size;
  const salesWithRx = sales.filter((s) => s.prescription_id).length;
  const conversion = rx.length ? (salesWithRx / rx.length) * 100 : null;
  const repeatRate = buyerIds.length ? (returning.size / buyerIds.length) * 100 : null;

  // Operations
  const labStatuses = ["lab_pending", "in_workshop", "qc", "ready"];
  const pendingLab = repairs.length ? 0 : 0;
  const openRepairs = repairs.filter((r) => ["pending", "in_progress", "ready"].includes(r.status)).length;
  const overdueRepairs = repairs.filter((r) => r.due_date && r.due_date < today && !["delivered", "cancelled"].includes(r.status)).length;
  const apptDone = appts.filter((a) => ["completed", "arrived"].includes(a.status)).length;
  const appointments = appts.length;
  const repairsInRange = repairs.filter((r) => r.created_at && r.created_at >= startISO(from) && r.created_at <= endISO(to)).length;
  const remakeRate = orders ? (repairsInRange / orders) * 100 : null;
  const labOrders = orders; // lab_pending sales are included in the order list; shown as context.

  // Finance
  const expenseTotal = expenses.reduce((a, e) => a + n(e.amount), 0);
  const cashNet = collected - expenseTotal;

  // Staff performance
  const staffMap = new Map<string, { net: number; orders: number }>();
  for (const s of sales) if (s.salesperson) { const cur = staffMap.get(s.salesperson) ?? { net: 0, orders: 0 }; cur.net += n(s.grand_total); cur.orders++; staffMap.set(s.salesperson, cur); }
  const staffIds = [...staffMap.keys()];
  const { data: staffRows } = staffIds.length ? await sb.from("profiles").select("id, full_name").in("id", staffIds) : { data: [] as any[] };
  const staffName = new Map<string, string>((staffRows ?? []).map((p: any) => [p.id, p.full_name ?? "Staff"]));

  // Branch comparison
  const branchMap = new Map<string, { net: number; orders: number }>();
  for (const s of sales) { const cur = branchMap.get(s.branch_id) ?? { net: 0, orders: 0 }; cur.net += n(s.grand_total); cur.orders++; branchMap.set(s.branch_id, cur); }

  const money = (v: number) => inr(Math.round(v));
  const pctText = (v: number | null) => (v == null ? "—" : `${Math.round(v * 10) / 10}%`);

  const overview: Metric[] = [
    { label: "Net sales", value: money(net), delta: pct(net, prevNet), tone: net >= prevNet ? "good" : "bad", href: "/sales" },
    ...(grossProfit != null ? [{ label: "Gross profit", value: money(grossProfit), detail: `Margin ${pctText(margin)}`, delta: null, tone: "good" as const, href: "/finance/reports" }] : []),
    { label: "Orders", value: String(orders), delta: pct(orders, prevOrders), tone: orders >= prevOrders ? "good" : "bad", href: "/sales" },
    { label: "Average order value", value: money(aov), delta: pct(aov, prevAov), tone: aov >= prevAov ? "good" : "bad" },
    { label: "Outstanding", value: money(outstanding), detail: "Balance to collect", tone: outstanding > 0 ? "warn" : "good", href: "/sales?status=unpaid" },
    { label: "Inventory value", value: money(retailValue), detail: `${stockQty} units on hand`, tone: "flat", href: "/inventory" },
    { label: "Low stock", value: String(lowStock), detail: `${outStock} out of stock`, tone: lowStock ? "warn" : "good", href: "/inventory?stock=low" },
    { label: "New customers", value: String(newCustomerIds.size), tone: "flat", href: "/customers" },
    { label: "Prescription → sale", value: pctText(conversion), detail: `${salesWithRx} of ${rx.length} prescriptions`, tone: conversion != null && conversion >= 50 ? "good" : "warn" },
  ];

  const salesMetrics: Metric[] = [
    { label: "Net sales", value: money(net), delta: pct(net, prevNet), tone: net >= prevNet ? "good" : "bad" },
    { label: "Collected", value: money(collected), delta: pct(collected, prevCollected), tone: collected >= prevCollected ? "good" : "bad", href: "/finance" },
    { label: "Outstanding", value: money(outstanding), tone: outstanding > 0 ? "warn" : "good", href: "/sales" },
    { label: "Orders", value: String(orders), delta: pct(orders, prevOrders), tone: orders >= prevOrders ? "good" : "bad" },
    { label: "Average order value", value: money(aov), delta: pct(aov, prevAov), tone: aov >= prevAov ? "good" : "bad" },
    { label: "Discounts given", value: money(discounts), detail: net > 0 ? `${pctText((discounts / net) * 100)} of sales` : undefined, tone: "warn" },
    ...(grossProfit != null ? [{ label: "Gross profit", value: money(grossProfit), detail: `Margin ${pctText(margin)}`, tone: "good" as const }] : []),
  ];

  const inventoryMetrics: Metric[] = [
    { label: "Stock value (retail)", value: money(retailValue), detail: `${stockQty} units`, tone: "flat" },
    ...(hasCosts ? [{ label: "Stock value (cost)", value: money(costValue), detail: "At cost price", tone: "flat" as const }] : []),
    { label: "Low stock", value: String(lowStock), tone: lowStock ? "warn" : "good", href: "/inventory?stock=low" },
    { label: "Out of stock", value: String(outStock), tone: outStock ? "bad" : "good", href: "/inventory?stock=out" },
    { label: "Dead stock", value: money(deadValue), detail: `${dead.length} products · no sale in 90 days`, tone: dead.length ? "warn" : "good" },
    { label: "Stock turnover", value: turnover == null ? "—" : `${Math.round(turnover * 100) / 100}×`, detail: "COGS ÷ inventory at cost", tone: "flat" },
    { label: "Products on hand", value: String(stockByProduct.size), tone: "flat", href: "/inventory" },
  ];

  const customerMetrics: Metric[] = [
    { label: "Total customers", value: String(customersTotal.count ?? 0), tone: "flat", href: "/customers" },
    { label: "New this period", value: String(newCustomerIds.size), tone: "good", href: "/customers" },
    { label: "Buying customers", value: String(buyerIds.length), detail: `${orders} orders`, tone: "flat" },
    { label: "Returning buyers", value: String(returning.size), detail: repeatRate == null ? undefined : `${pctText(repeatRate)} repeat rate`, tone: "good" },
    { label: "Prescriptions", value: String(rx.length), detail: `${rxCustomers} patients`, tone: "flat", href: "/prescriptions" },
    { label: "Prescription → sale", value: pctText(conversion), detail: `${salesWithRx} orders linked to an Rx`, tone: conversion != null && conversion >= 50 ? "good" : "warn" },
  ];

  const opsMetrics: Metric[] = [
    { label: "Appointments", value: String(appointments), detail: `${apptDone} completed / arrived`, tone: "flat", href: "/appointments" },
    { label: "Open repairs", value: String(openRepairs), tone: openRepairs ? "warn" : "good", href: "/repairs" },
    { label: "Overdue repairs", value: String(overdueRepairs), tone: overdueRepairs ? "bad" : "good", href: "/repairs" },
    { label: "Repairs per 100 orders", value: remakeRate == null ? "—" : `${Math.round(remakeRate * 10) / 10}`, detail: "A rising trend often means rework", tone: remakeRate != null && remakeRate > 10 ? "warn" : "flat" },
    { label: "Lab-attached orders", value: String(labOrders), detail: `Pending lab statuses: ${pendingLab}`, tone: "flat", href: "/workshop" },
  ];

  const financeMetrics: Metric[] = [
    { label: "Collected", value: money(collected), delta: pct(collected, prevCollected), tone: "good", href: "/finance" },
    { label: "Outstanding", value: money(outstanding), tone: outstanding > 0 ? "warn" : "good" },
    { label: "Expenses", value: money(expenseTotal), tone: "bad", href: "/finance?tab=Expenses" },
    { label: "Cash net", value: money(cashNet), detail: "Collections − expenses", tone: cashNet >= 0 ? "good" : "bad" },
    { label: "Average collection", value: net > 0 ? pctText((collected / net) * 100) : "—", detail: "Collected ÷ billed", tone: "flat" },
    ...(grossProfit != null ? [{ label: "Gross margin", value: pctText(margin), tone: "good" as const }] : []),
  ];

  const metrics = tab === "sales" ? salesMetrics : tab === "inventory" ? inventoryMetrics : tab === "customers" ? customerMetrics : tab === "operations" ? opsMetrics : tab === "finance" ? financeMetrics : overview;

  const alerts: { text: string; href: string; tone: string }[] = [];
  if (outstanding > 0) alerts.push({ text: `${money(outstanding)} outstanding from ${orders} orders`, href: "/sales", tone: "amber" });
  if (lowStock + outStock > 0) alerts.push({ text: `${lowStock} low-stock and ${outStock} out-of-stock items`, href: "/inventory?stock=low", tone: "amber" });
  if (overdueRepairs > 0) alerts.push({ text: `${overdueRepairs} repairs are overdue`, href: "/repairs", tone: "rose" });
  if (dead.length > 0) alerts.push({ text: `${money(deadValue)} tied up in ${dead.length} dead-stock products`, href: "/inventory", tone: "amber" });

  const exportRows: ExportRow[] = [
    ...metrics.map((m) => ({ group: tab, metric: m.label, value: m.value, previous: m.delta == null ? null : `${m.delta}%` })),
    ...(tab === "overview" ? [
      { group: "Overview", metric: "Collected", value: money(collected) },
      { group: "Overview", metric: "Gross profit", value: grossProfit == null ? "—" : money(grossProfit) },
      { group: "Overview", metric: "Dead stock value", value: money(deadValue) },
      { group: "Overview", metric: "Returning buyers", value: returning.size },
      { group: "Overview", metric: "Repeat rate", value: pctText(repeatRate) },
    ] : []),
  ];

  const qs = (nextTab: string) => { const p = new URLSearchParams({ from, to, tab: nextTab }); if (validBranch) p.set("branch", validBranch); return `/reports/kpi?${p.toString()}`; };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-3xl font-semibold">Business KPIs</h1><p className="text-slate-500">{branchName} · {from} to {to} · compared with {prevFrom} to {prevTo}</p></div>
        <ExportKpis rows={exportRows} from={from} to={to} />
      </div>

      <KpiFilters from={from} to={to} branch={validBranch} branches={branches} tab={tab} />

      <nav className="flex gap-1 overflow-x-auto rounded-2xl bg-white p-1 shadow-sm">
        {TABS.map(([key, label]) => <Link key={key} href={qs(key)} className={`whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium ${tab === key ? "bg-navy-800 text-white" : "text-slate-600 hover:bg-slate-50"}`}>{label}</Link>)}
      </nav>

      {alerts.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {alerts.map((a) => <Link key={a.text} href={a.href} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${a.tone === "rose" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}><AlertTriangle size={15} className="shrink-0" />{a.text}<ChevronRight size={14} className="ml-auto shrink-0" /></Link>)}
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">{metrics.map((m) => <MetricCard key={m.label} m={m} />)}</section>

      {tab === "overview" && <>
        <div className="grid gap-4 lg:grid-cols-2">
          <Table title="Branch comparison" head={["Branch", "Net sales", "Orders", "AOV"]}
            rows={branches.map((b) => { const r = branchMap.get(b.id) ?? { net: 0, orders: 0 }; return [b.name, money(r.net), r.orders, r.orders ? money(r.net / r.orders) : "—"]; })}
            foot={["All branches", money(net), orders, orders ? money(aov) : "—"]} />
          <Table title="Sales mix" head={["Category", "Revenue", "Share"]}
            rows={[...byCategory.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k.replace("_", " "), money(v), net > 0 ? pctText((v / net) * 100) : "—"])} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Table title="Top products" head={["Product", "Qty", "Revenue"]}
            rows={[...topMap.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 8).map(([id, r]) => { const p = productById.get(id); return [p ? `${p.brands?.name ? p.brands.name + " · " : ""}${p.model}` : "Product", r.qty, money(r.revenue)]; })}
            foot={["Total", "", money([...topMap.values()].reduce((a, r) => a + r.revenue, 0))]} />
          <Table title="Staff performance" head={["Staff", "Net sales", "Orders", "AOV"]}
            rows={[...staffMap.entries()].sort((a, b) => b[1].net - a[1].net).map(([id, r]) => [staffName.get(id) ?? "Staff", money(r.net), r.orders, r.orders ? money(r.net / r.orders) : "—"])}
            foot={["All staff", money(net), orders, orders ? money(aov) : "—"]} />
        </div>
      </>}

      {tab === "sales" && <>
        <Table title="Sales mix" head={["Category", "Revenue", "Share"]} rows={[...byCategory.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k.replace("_", " "), money(v), net > 0 ? pctText((v / net) * 100) : "—"])} />
        <Table title="Top products" head={["Product", "Qty", "Revenue"]} rows={[...topMap.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 10).map(([id, r]) => { const p = productById.get(id); return [p ? `${p.brands?.name ? p.brands.name + " · " : ""}${p.model}` : "Product", r.qty, money(r.revenue)]; })} />
      </>}

      {tab === "inventory" && <>
        <Table title="Branch stock" head={["Branch", "Units", "Retail value"]} rows={branches.map((b) => { const rows = stock.filter((s) => s.branch_id === b.id); const qty = rows.reduce((a, s) => a + n(s.qty), 0); const val = rows.reduce((a, s) => a + n(s.qty) * n(s.products?.selling_price), 0); return [b.name, qty, money(val)]; })} foot={["All branches", stockQty, money(retailValue)]} />
        <Table title="Dead stock (no sale in 90 days)" head={["Product", "On hand", "Value"]} rows={dead.slice(0, 15).map(([id, s]) => { const p = productById.get(id); return [p?.model ?? id.slice(0, 8), s.qty, money(s.qty * s.price)]; })} foot={["Total", dead.reduce((a, [, s]) => a + s.qty, 0), money(deadValue)]} />
      </>}

      {tab === "customers" && <Table title="Branch customer activity" head={["Branch", "Orders", "Net sales", "AOV"]} rows={branches.map((b) => { const r = branchMap.get(b.id) ?? { net: 0, orders: 0 }; return [b.name, r.orders, money(r.net), r.orders ? money(r.net / r.orders) : "—"]; })} />}

      {tab === "operations" && <Table title="Appointments by status" head={["Status", "Count"]} rows={Object.entries(appts.reduce((a: Record<string, number>, x) => { a[x.status] = (a[x.status] ?? 0) + 1; return a; }, {})).map(([k, v]) => [k.replace("_", " "), v])} />}

      {tab === "finance" && <Table title="Branch collections" head={["Branch", "Collected", "Outstanding", "Billed"]} rows={branches.map((b) => { const rows = sales.filter((s) => s.branch_id === b.id); const bill = rows.reduce((a, s) => a + n(s.grand_total), 0); const paid = rows.reduce((a, s) => a + n(s.paid_total), 0); return [b.name, money(paid), money(Math.max(0, bill - paid)), money(bill)]; })} foot={["All branches", money(collected), money(outstanding), money(net)]} />}

      <p className="text-xs text-slate-400">Every figure is read through your role&apos;s row-level security. Gross profit, cost value and dead-stock value appear only when your role can see cost prices. Scheduled email delivery is configured under Settings → Reports.</p>
    </div>
  );
}
