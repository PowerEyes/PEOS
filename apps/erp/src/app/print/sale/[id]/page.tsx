import { notFound } from "next/navigation";
import { printSb } from "@/lib/doclinks";
import { getScopeCtx } from "@/lib/branch-scope";
import { BarcodeSvg } from "@/components/BarcodeSvg";
import { getSettingsSnapshot } from "@/lib/settings-catalog";
import { getPrintBrand, dmy } from "@/lib/print-brand";
import { A5Sheet, PartyMeta, PaidStamp } from "@/components/print/A5Sheet";

const n2 = (v: unknown) => Number(v ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Reference prints Gross Rate ungrouped with no forced decimals ("2000", "7238.1").
const g2 = (v: unknown) => String(Number(Number(v ?? 0).toFixed(2)));

export default async function SalePrint({ params, searchParams }: { params: { id: string }; searchParams: { dt?: string } }) {
  const sb = await printSb("sale", params.id, searchParams?.dt);
  const { scope } = await getScopeCtx();
  let q = sb.from("sales").select("*, customers!sales_customer_id_fkey(*), sale_lines(*), payments(*), branches(*)").eq("id", params.id); if (scope) q = q.eq("branch_id", scope);
  const { data: s } = await q.single();
  if (!s) notFound();
  const settings = await getSettingsSnapshot({ client: sb, context: { orgId: s.org_id, branchId: s.branch_id ?? scope ?? undefined }, allowedSources: ["org_settings", "branch_settings", "storage"] });
  const cfg = (k: string) => settings.values[k];
  const brand = await getPrintBrand(sb, s.org_id, s.branch_id);
  const gstin = s.gst_applied ? (brand.gstin || (typeof cfg("tax.gstin") === "string" ? String(cfg("tax.gstin")) : "") || null) : null;
  const footerNote = typeof cfg("tax.invoice_footer") === "string" && cfg("tax.invoice_footer") ? String(cfg("tax.invoice_footer")) : null;
  const c = s.customers, isQ = s.kind === "quotation";
  const lines = [...s.sale_lines].sort((a: any, z: any) => a.line_no - z.line_no);
  const bal = Number(s.grand_total) - Number(s.paid_total);
  const igst = Number(s.igst_total) > 0, gst = !!s.gst_applied;
  const title = isQ ? "QUOTATION" : gst ? "TAX INVOICE" : "BILL OF SUPPLY";
  const disc = (l: any) => Number(l.unit_price) * Number(l.qty) * Number(l.discount_pct || 0) / 100;
  const gross = (l: any) => Number(l.unit_price) * Number(l.qty) - disc(l);
  const sumGross = lines.reduce((a: number, l: any) => a + gross(l), 0);
  const sumQty = lines.reduce((a: number, l: any) => a + Number(l.qty), 0);
  const { data: sp } = s.salesperson ? await sb.from("profiles").select("full_name").eq("id", s.salesperson).maybeSingle() : { data: null };
  const signer = sp?.full_name ?? null;
  return (
    <A5Sheet brand={brand} title={title} buttonLabel={`Print ${title} (A5)`} underlineTitle={false}
      footer={null}>
      {!isQ && bal <= 0 && <PaidStamp name={brand.name} sub={brand.branchName} />}
      <PartyMeta
        left={<><p>Customer:</p><p className="mt-1.5 text-[10pt]">({c.customer_code}) {c.full_name}</p>
          <p className="mt-3">Phone : {c.whatsapp || ""}</p><p>Mobile : {c.phone ?? ""}</p><p>Email : {c.email ?? ""}</p>
          {s.recipient_gstin && <p>Customer GSTIN : {s.recipient_gstin}</p>}</>}
        rightTop={<div className="flex justify-end"><BarcodeSvg value={s.code} height={24} width={1} displayValue={false} /></div>}
        rows={[
          ["Sales No", s.code],
          ["Sales Date", dmy(s.created_at)],
          isQ ? ["Valid till", dmy(s.valid_until)] : ["Order No", s.order_no || s.code],
          ["Sales Person", signer ?? ""],
          ["Delivered By", signer ?? ""],
        ] as any} />
      <table className="mt-2 w-full text-[8.5pt]">
        <thead><tr className="border-y border-black">
          {["S No", "Product Desc", "Qty", "Rate (₹)", "Disc (₹)", "Gross Rate (₹)"].map((h) => <th key={h} className="px-1 py-1 text-left font-normal">{h}</th>)}
          {gst && <th className="px-1 py-1 text-left font-normal">HSN</th>}
          {gst && (igst ? <><th className="px-1 text-left font-normal">IGST%</th><th className="px-1 text-left font-normal">IGST (₹)</th></>
            : <><th className="px-1 text-left font-normal">CGST%</th><th className="px-1 text-left font-normal">CGST (₹)</th><th className="px-1 text-left font-normal">SGST%</th><th className="px-1 text-left font-normal">SGST (₹)</th></>)}
          <th className="px-1 py-1 text-right font-normal">Amount (₹)</th></tr></thead>
        <tbody>{lines.map((l: any, i: number) => (
          <tr key={l.id} className="align-top">
            <td className="px-1 py-0.5">{l.line_no ?? i + 1}</td>
            <td className="px-1 py-0.5">{l.description}{l.details && <span className="block text-[7.5pt]">{l.details}</span>}</td>
            <td className="px-1 py-0.5">{n2(l.qty)}</td><td className="px-1 py-0.5">{n2(l.unit_price)}</td><td className="px-1 py-0.5">{n2(disc(l))}</td><td className="px-1 py-0.5">{g2(gross(l))}</td>
            {gst && <td className="px-1 py-0.5">{l.hsn || ""}</td>}
            {gst && (igst ? <><td className="px-1 py-0.5">{l.igst_pct}%</td><td className="px-1 py-0.5">{n2(l.igst_amt)}</td></>
              : <><td className="px-1 py-0.5">{l.cgst_pct}%</td><td className="px-1 py-0.5">{n2(l.cgst_amt)}</td><td className="px-1 py-0.5">{l.sgst_pct}%</td><td className="px-1 py-0.5">{n2(l.sgst_amt)}</td></>)}
            <td className="px-1 py-0.5 text-right">{n2(l.line_total)}</td></tr>))}
        </tbody>
        <tfoot>
          <tr className="text-[8.5pt]">
            <td colSpan={gst ? (igst ? 9 : 11) : 6} className="px-1 py-0.5 text-right">Other Charges</td>
            <td className="px-1 py-0.5 text-right">₹ {n2(s.other_charges ?? 0)}</td>
          </tr>
          <tr className="border-y border-black font-semibold">
            <td className="px-1 py-1" colSpan={2}>Grand Total</td><td className="px-1">{n2(sumQty)}</td><td></td><td></td><td className="px-1">₹ {n2(sumGross)}</td>
            {gst && <td></td>}
            {gst && (igst ? <><td></td><td className="px-1">₹ {n2(s.igst_total)}</td></> : <><td></td><td className="px-1">₹ {n2(s.cgst_total)}</td><td></td><td className="px-1">₹ {n2(s.sgst_total)}</td></>)}
            <td className="px-1 text-right">₹ {n2(s.grand_total)}</td>
          </tr>
        </tfoot>
      </table>
      <div className="mt-2 flex justify-between gap-6 text-[8.5pt]">
        <div>
          <p>Remarks : {s.notes ?? ""}</p>
          {gstin && <p className="mt-1">GST No : {gstin}</p>}
          {brand.udyam && <p>UDYAM : {brand.udyam}</p>}
          {isQ && <p className="mt-1">Valid for {Number(cfg("sales.quote_valid_days")) || 14} days. Not a tax invoice.</p>}
          {footerNote && <p className="mt-1">{footerNote}</p>}
        </div>
        {!isQ && bal > 0 && <div className="text-right"><p>Paid : ₹ {n2(s.paid_total)}</p><p className="font-bold">Balance Due : ₹ {n2(bal)}</p></div>}
      </div>
    </A5Sheet>
  );
}
