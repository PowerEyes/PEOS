import { notFound } from "next/navigation";
import { printSb } from "@/lib/doclinks";
import { inr } from "@poweros/business-rules";
import { getScopeCtx } from "@/lib/branch-scope";
import { getPrintBrand, dmyTime } from "@/lib/print-brand";
import { A5Sheet, PartyMeta, PRINT_TD as td } from "@/components/print/A5Sheet";

export default async function ReceiptPrint({ params, searchParams }: { params: { id: string }; searchParams: { dt?: string } }) {
  const sb = await printSb("receipt", params.id, searchParams?.dt);
  const { scope } = await getScopeCtx();
  let q = sb.from("payments").select("*, sales!inner(code, branch_id, grand_total, paid_total, customers!sales_customer_id_fkey(full_name, customer_code, phone))").eq("id", params.id); if (scope) q = q.eq("sales.branch_id", scope);
  const { data: p } = await q.single();
  if (!p) notFound();
  const s = p.sales, bal = Math.max(Number(s?.grand_total) - Number(s?.paid_total), 0);
  const brand = await getPrintBrand(sb, p.org_id, s?.branch_id);
  const c = s?.customers;
  return (
    <A5Sheet brand={brand} title="PAYMENT RECEIPT" buttonLabel="Print receipt (A5)">
      <PartyMeta left={<><p>Received from:</p><p className="mt-1.5 text-[10pt] font-semibold">({c?.customer_code}) {c?.full_name}</p><p className="mt-3">Mobile : {c?.phone}</p></>}
        rows={[["Receipt Date", dmyTime(p.created_at)], ["Against Sales No", s?.code], ["Mode", `${p.method}${p.reference ? ` (${p.reference})` : ""}`]]} />
      <table className="mt-4 w-full text-[10pt]"><tbody>
        <tr><td className={td}>Amount received</td><td className={`${td} text-right text-[13pt] font-bold`}>{inr(p.amount)}</td></tr>
        <tr><td className={td}>Order total</td><td className={`${td} text-right`}>{inr(s?.grand_total)}</td></tr>
        <tr><td className={td}>Balance after this receipt</td><td className={`${td} text-right font-semibold`}>{inr(bal)}</td></tr></tbody></table>
      <p className="mt-3 text-[8pt]">This is a computer generated receipt. Thank you for choosing {brand.name}.</p>
    </A5Sheet>
  );
}
