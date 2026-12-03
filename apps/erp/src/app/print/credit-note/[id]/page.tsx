import { notFound } from "next/navigation";
import { printSb } from "@/lib/doclinks";
import { inr } from "@poweros/business-rules";
import { getScopeCtx } from "@/lib/branch-scope";
import { getPrintBrand, dmy } from "@/lib/print-brand";
import { A5Sheet, PartyMeta, PRINT_TH as th, PRINT_TD as td } from "@/components/print/A5Sheet";

export default async function CNPrint({ params, searchParams }: { params: { id: string }; searchParams: { dt?: string } }) {
  const sb = await printSb("credit_note", params.id, searchParams?.dt);
  const { scope } = await getScopeCtx();
  let q = sb.from("credit_notes").select("*, customers(*), credit_note_lines(*)").eq("id", params.id); if (scope) q = q.eq("branch_id", scope);
  const { data: cn } = await q.single();
  if (!cn) notFound();
  const brand = await getPrintBrand(sb, cn.org_id, cn.branch_id);
  const lines = cn.credit_note_lines, c = cn.customers;
  return (
    <A5Sheet brand={brand} title="CREDIT NOTE" buttonLabel="Print credit note (A5)"
      footer={<p className="mb-2 text-left text-[7.5pt]">Issued under Section 34 of the CGST Act, 2017. The original invoice {cn.original_sale_id?.slice(-8)} has not been modified.</p>}>
      <PartyMeta left={<><p>Customer:</p><p className="mt-1.5 text-[10pt] font-semibold">({c?.customer_code}) {c?.full_name}</p><p className="mt-3">Reason : {cn.reason}</p><p>Refund method : {cn.refund_method ?? "store credit"}</p></>}
        rows={[["Credit Note No", cn.code], ["Date", dmy(cn.created_at)], ["Against Invoice", cn.original_sale_id?.slice(-8)]]} />
      <table className="mt-2 w-full text-[8.5pt]">
        <thead><tr>{["S No", "Item", "Qty", "Taxable (₹)", "CGST (₹)", "SGST (₹)", "Amount (₹)"].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody>{lines.map((l: any, i: number) => <tr key={l.id}><td className={`${td} text-center`}>{i + 1}</td><td className={td}>{l.description}</td><td className={`${td} text-center`}>{l.qty}</td>
          <td className={`${td} text-right`}>{inr(l.taxable_value)}</td><td className={`${td} text-right`}>{Number(l.cgst_amt) > 0 ? inr(l.cgst_amt) : "-"}</td><td className={`${td} text-right`}>{Number(l.sgst_amt) > 0 ? inr(l.sgst_amt) : "-"}</td><td className={`${td} text-right`}>{inr(l.line_total)}</td></tr>)}
          <tr className="font-semibold"><td className={td} colSpan={4}>Grand Total (credit)</td><td className={`${td} text-right`}>{inr(cn.cgst_total)}</td><td className={`${td} text-right`}>{inr(cn.sgst_total)}</td><td className={`${td} text-right`}>{inr(cn.grand_total)}</td></tr></tbody></table>
    </A5Sheet>
  );
}
