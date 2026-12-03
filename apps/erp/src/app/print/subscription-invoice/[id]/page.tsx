import { notFound } from "next/navigation";
import { inr } from "@poweros/business-rules";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseBilling } from "@/lib/supabase/admin";
import { A5Sheet, PartyMeta, PRINT_TH as th0, PRINT_TD as td } from "@/components/print/A5Sheet";
import { dmy } from "@/lib/print-brand";

// Tax invoice for a SaaS subscription. RLS scopes the read to the caller's org, so
// a session can only ever print its own invoices. Same print route convention as
// receipts/credit notes: browser print → Save as PDF (see PrintButton).
export default async function SubscriptionInvoicePrint({ params }: { params: { id: string } }) {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) notFound();

  // RLS must verify that this session is entitled to the invoice *before* any
  // elevated call happens. platform_billing_identity() reads platform settings
  // and is service-role only, so it is fetched only after that tenant check.
  const { data: inv } = await sb.from("subscription_invoices")
    .select("*, plan:billing_plans(name, code, interval)")
    .eq("id", params.id)
    .maybeSingle();
  if (!inv) notFound();

  const { data: org } = await sb.from("organizations")
    .select("name, legal_name, billing_address")
    .eq("id", inv.org_id)
    .maybeSingle();
  if (!org) notFound();

  const { data: identity, error: identityError } = await supabaseBilling().rpc("platform_billing_identity");
  if (identityError) throw identityError;

  const { data: seller } = await sb.from("organizations").select("name").limit(1).maybeSingle();

  const total = Number(inv.amount_minor) || 0;
  const tax = Number(inv.tax_minor) || 0;
  const taxable = total - tax;
  const cgst = Math.round(tax / 2);
  const sgst = tax - cgst;
  const rateBp = Number(identity?.gst_rate_bp ?? 1800);
  const gstin = String(identity?.gstin ?? "");

  const th = th0;

  const plan: any = inv.plan;
  const brand = { name: String(seller?.name ?? "PowerOS"), logo: null, address: "", phone: "", email: "", gstin: gstin || null, udyam: null, branchName: "" };
  return (
    <A5Sheet brand={brand} title="TAX INVOICE (SUBSCRIPTION)" buttonLabel="Download invoice (A5 PDF)">
      <PartyMeta left={<><p>Billed to:</p><p className="mt-1.5 text-[10pt] font-semibold">{org.legal_name || org.name}</p>{org.billing_address && <p>{org.billing_address}</p>}</>}
        rows={[["Invoice No", inv.invoice_no], ["Issued", dmy(inv.issued_at)], ["Due", dmy(inv.due_at)], ["GSTIN", gstin], ["Status", String(inv.status).toUpperCase()], ["Paid on", dmy(inv.paid_at)]]} />
      <table className="mt-2 w-full text-[9pt]">
        <thead><tr><th className={th}>Description</th><th className={th}>Taxable</th><th className={th}>CGST {(rateBp / 200).toFixed(2)}%</th><th className={th}>SGST {(rateBp / 200).toFixed(2)}%</th><th className={th}>Total</th></tr></thead>
        <tbody><tr><td className={td}><b>{plan?.name ?? "Subscription"}</b><span className="block text-[8pt]">PowerOS {plan?.interval ? `${plan.interval}ly ` : ""}subscription{plan?.code ? ` · ${plan.code}` : ""}</span></td>
          <td className={`${td} text-right`}>{inr(taxable / 100)}</td><td className={`${td} text-right`}>{inr(cgst / 100)}</td><td className={`${td} text-right`}>{inr(sgst / 100)}</td><td className={`${td} text-right font-semibold`}>{inr(total / 100)}</td></tr></tbody></table>
      <p className="mt-2 text-[8pt]">Computer-generated invoice, valid without signature. GST at {rateBp / 100}% on the taxable value.{inv.status !== "paid" && " Not yet paid — payment settles automatically through Razorpay."}</p>
    </A5Sheet>
  );
}
