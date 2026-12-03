import Link from "next/link";
import { anonDb } from "@/lib/db";
export const revalidate = 300;
export const metadata = { title: "Pricing" };
const inr = (minor: number, cur: string) => new Intl.NumberFormat("en-IN", { style: "currency", currency: cur || "INR", maximumFractionDigits: 0 }).format(minor / 100);
const lim = (n: number | null, label: string) => n == null ? `Unlimited ${label}` : `${n.toLocaleString("en-IN")} ${label}`;
const label = (k: string) => k.replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
export default async function Pricing() {
  const { data, error } = await anonDb().rpc("public_plans");
  const plans = (data ?? []) as any[];
  return (<div className="mx-auto max-w-6xl px-4 py-14"><h1 className="text-center text-3xl font-bold">Pricing</h1>
    {error || plans.length === 0 ? <p className="mt-10 text-center text-slate-600">Plans are being finalised. <Link className="underline" href="/contact">Contact us</Link> for a quote.</p> :
      <div className="mt-10 grid gap-5 md:grid-cols-3">{plans.map(p => <div key={p.code} className="flex flex-col rounded-2xl border p-6"><h2 className="text-xl font-semibold">{p.name}</h2>
        <p className="mt-2 text-3xl font-bold">{p.price_minor == null ? "Custom" : <>{inr(p.price_minor, p.currency)}<span className="text-sm font-normal text-slate-500"> / {p.interval}</span></>}</p>
        {p.trial_days > 0 && <p className="text-sm text-slate-500">{p.trial_days}-day free trial</p>}
        <ul className="mt-4 flex-1 space-y-1.5 text-sm text-slate-700"><li>{lim(p.max_branches, "branches")}</li><li>{lim(p.max_employees, "staff")}</li><li>{lim(p.max_customers, "customers")}</li>{p.storage_mb != null && <li>{(p.storage_mb / 1000).toLocaleString("en-IN")} GB storage</li>}
          {Object.entries(p.features ?? {}).filter(([, v]) => v).map(([k, v]) => <li key={k}>{label(k)}{typeof v === "string" ? ` (${v})` : ""}</li>)}</ul>
        {p.price_minor == null ? <Link href={`/contact?plan=${encodeURIComponent(p.code)}`} className="btn mt-6">Talk to sales</Link> : <Link href={`/auth/signup?plan=${encodeURIComponent(p.code)}`} className="btn mt-6">{p.trial_days > 0 ? "Start free trial" : `Choose ${p.name}`}</Link>}</div>)}</div>}
    <p className="mt-6 text-center text-xs text-slate-500">Prices exclude GST (18%). A GST invoice is issued for every payment. Cancel any time; your data stays exportable.</p>
    {plans.length > 0 && <Compare plans={plans} />}
    <Faq /></div>);
}

const rowDefs: [string, (p: any) => string][] = [["Branches", (p) => p.max_branches == null ? "Unlimited" : String(p.max_branches)], ["Staff users", (p) => p.max_employees == null ? "Unlimited" : String(p.max_employees)], ["Customers", (p) => p.max_customers == null ? "Unlimited" : p.max_customers.toLocaleString("en-IN")]];
function Compare({ plans }: { plans: any[] }) {
  const featureKeys = [...new Set(plans.flatMap((p) => Object.entries(p.features ?? {}).filter(([, v]) => v).map(([k]) => k)))];
  return (<section className="mt-14 overflow-x-auto" aria-labelledby="cmp"><h2 id="cmp" className="mb-4 text-center text-2xl font-bold">Compare plans</h2>
    <table className="w-full min-w-[32rem] text-sm"><thead><tr className="border-b text-left"><th className="p-3 font-medium text-slate-500"><span className="sr-only">Feature</span></th>{plans.map((p) => <th key={p.code} className="p-3 font-semibold">{p.name}</th>)}</tr></thead><tbody>
      {rowDefs.map(([l, f]) => <tr key={l} className="border-b"><th scope="row" className="p-3 text-left font-normal text-slate-600">{l}</th>{plans.map((p) => <td key={p.code} className="p-3">{f(p)}</td>)}</tr>)}
      {featureKeys.map((k) => <tr key={k} className="border-b"><th scope="row" className="p-3 text-left font-normal text-slate-600">{label(k)}</th>{plans.map((p) => <td key={p.code} className="p-3">{p.features?.[k] ? <span aria-label="Included">✓</span> : <span aria-label="Not included" className="text-slate-300">—</span>}</td>)}</tr>)}
    </tbody></table></section>);
}
const faqs: [string, string][] = [
  ["Is there a free trial?", "Yes — plans with a trial let you use everything for the trial period without entering a card. We remind you before it ends."],
  ["What happens when the trial or a payment lapses?", "Your data stays safe and readable and you can export it. New entries pause until you choose a plan or pay the open invoice."],
  ["Can I change or cancel my plan?", "Yes. Upgrade, downgrade or cancel from Subscription inside the app. Changes apply from the next billing period unless stated."],
  ["Do prices include GST?", "No. GST is added at checkout and shown on your tax invoice."],
  ["Where is my data stored and who can see it?", "Each business's data is isolated from every other business. See our Security page for details."],
  ["Do you support multiple branches?", "Yes. Branch limits depend on the plan; stock, cash and staff access are scoped per branch."],
];
function Faq() {
  return (<section className="mx-auto mt-14 max-w-3xl" aria-labelledby="faq"><h2 id="faq" className="mb-4 text-center text-2xl font-bold">Frequently asked questions</h2>
    <div className="divide-y rounded-2xl border">{faqs.map(([q, a]) => <details key={q} className="group p-4"><summary className="cursor-pointer font-medium">{q}</summary><p className="mt-2 text-sm text-slate-600">{a}</p></details>)}</div></section>);
}
