import { notFound } from "next/navigation";
import { printSb } from "@/lib/doclinks";
import { inr } from "@poweros/business-rules";
import { BarcodeSvg } from "@/components/BarcodeSvg";
import { getScopeCtx } from "@/lib/branch-scope";
import { getPrintBrand, dmy } from "@/lib/print-brand";
import { A5Sheet, PartyMeta, PRINT_TD as td } from "@/components/print/A5Sheet";

export default async function RepairPrint({ params, searchParams }: { params: { id: string }; searchParams: { dt?: string } }) {
  const sb = await printSb("repair", params.id, searchParams?.dt);
  const { scope } = await getScopeCtx();
  let q = sb.from("repairs").select("*, customers(*)").eq("id", params.id); if (scope) q = q.eq("branch_id", scope);
  const { data: r } = await q.single();
  if (!r) notFound();
  const brand = await getPrintBrand(sb, r.org_id, r.branch_id);
  const c = r.customers;
  return (
    <A5Sheet brand={brand} title="REPAIR CARD" buttonLabel="Print repair card (A5)"
      barcode={<div className="flex justify-end"><BarcodeSvg value={r.code} height={24} width={1} displayValue={false} /></div>}
      footer={<div className="mb-2 grid grid-cols-3 gap-3 text-left text-[8.5pt]">{["Item received & inspected", "Repair completed", "Customer collected"].map((t) => <div key={t} className="border-t border-black pt-1"><span className="mr-1 inline-block h-3 w-3 border border-black align-middle" />{t}</div>)}</div>}>
      <PartyMeta left={<><p>Customer:</p><p className="mt-1.5 text-[10pt] font-semibold">({c?.customer_code}) {c?.full_name}</p><p className="mt-3">Mobile : {c?.phone}</p>{r.referred_by && <p>Referred by : {r.referred_by}</p>}</>}
        rows={[["Repair No", r.code], ["Received", dmy(r.created_at)], ["Due", dmy(r.due_date)], ["Priority", String(r.priority ?? "").toUpperCase()]]} />
      <table className="mt-2 w-full text-[9pt]"><tbody>
        <tr><td className={`${td} w-[30mm]`}>Item</td><td className={td}>{[r.item_brand, r.item_model, r.item_color, r.item_type].filter(Boolean).join(" · ")}{r.frame_no ? ` | Frame no: ${r.frame_no}` : ""}</td></tr>
        <tr><td className={td}>Problem reported</td><td className={td}>{r.problem}</td></tr>
        {r.technician_notes && <tr><td className={td}>Technician notes</td><td className={td}>{r.technician_notes}</td></tr>}
        <tr><td className={td}>Repair charges</td><td className={`${td} text-right`}>{inr(r.repair_charges)}</td></tr>
        <tr><td className={td}>Parts cost</td><td className={`${td} text-right`}>{inr(r.parts_cost)}</td></tr>
        {Number(r.discount) > 0 && <tr><td className={td}>Discount</td><td className={`${td} text-right`}>-{inr(r.discount)}</td></tr>}
        <tr className="font-bold"><td className={td}>Total</td><td className={`${td} text-right`}>{inr(r.total_amount)}</td></tr></tbody></table>
    </A5Sheet>
  );
}
