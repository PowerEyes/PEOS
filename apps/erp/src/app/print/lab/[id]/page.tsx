import { notFound } from "next/navigation";
import { printSb } from "@/lib/doclinks";
import { BarcodeSvg } from "@/components/BarcodeSvg";
import { getScopeCtx } from "@/lib/branch-scope";
import { getPrintBrand, signed, dmy } from "@/lib/print-brand";
import { A5Sheet, PartyMeta, PRINT_TH as th, PRINT_TD as td } from "@/components/print/A5Sheet";

export default async function LabPrint({ params, searchParams }: { params: { id: string }; searchParams: { dt?: string } }) {
  const sb = await printSb("lab", params.id, searchParams?.dt);
  const { scope } = await getScopeCtx();
  let q = sb.from("lab_orders").select("*, customers!lab_orders_customer_id_fkey(full_name, customer_code, phone), sales(code)").eq("id", params.id); if (scope) q = q.eq("branch_id", scope);
  const { data: l } = await q.single();
  if (!l) notFound();
  const brand = await getPrintBrand(sb, l.org_id, l.branch_id);
  return (
    <A5Sheet brand={brand} title="LAB JOB CARD" buttonLabel="Print job card (A5)"
      barcode={<div className="flex justify-end"><BarcodeSvg value={l.code} height={24} width={1} displayValue={false} /></div>}
      footer={<div className="mb-2 grid grid-cols-4 gap-3 text-left text-[8.5pt]">{["Lenses received", "Edging done", "Fitting done", "QC passed"].map((t) => <div key={t} className="border-t border-black pt-1"><span className="mr-1 inline-block h-3 w-3 border border-black align-middle" />{t}</div>)}</div>}>
      <PartyMeta left={<><p>Customer:</p><p className="mt-1.5 text-[10pt] font-semibold">({l.customers.customer_code}) {l.customers.full_name}</p><p className="mt-3">Mobile : {l.customers.phone}</p></>}
        rows={[["Job No", l.code], ["Sales No", l.sales?.code], ["Rx No", l.rx_code ?? ""], ["Due", dmy(l.due_date) + (l.priority === "urgent" ? "  URGENT" : "")], ["Technician", l.assigned_to ?? ""]]} />
      <table className="mt-2 w-full text-[10pt]">
        <thead><tr>{["", "SPH.", "CYL.", "AXIS", "ADD", "PD (far / near)"].map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
        <tbody>{(["od", "os"] as const).map((s, i) => <tr key={s}><td className={`${td} text-center`}>{s === "od" ? "RIGHT EYE" : "LEFT EYE"}</td><td className={`${td} text-center`}>{signed(l[`${s}_sph`])}</td><td className={`${td} text-center`}>{signed(l[`${s}_cyl`])}</td><td className={`${td} text-center`}>{l[`${s}_axis`] ?? ""}</td><td className={`${td} text-center`}>{signed(l[`${s}_add`])}</td>{i === 0 && <td className={`${td} text-center`} rowSpan={2}>{l.pd_far ?? "-"} / {l.pd_near ?? "-"} mm</td>}</tr>)}</tbody></table>
      <p className="mt-2 text-[9.5pt]"><b>Lens :</b> {l.lens_desc}{l.lens_details ? ` | ${l.lens_details}` : ""}</p>
      <p className="text-[9.5pt]"><b>Frame :</b> {l.frame_desc ?? "Customer's own frame"}</p>
    </A5Sheet>
  );
}
