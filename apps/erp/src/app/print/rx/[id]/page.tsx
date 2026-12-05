import { notFound } from "next/navigation";
import { printSb } from "@/lib/doclinks";
import { getScopeCtx } from "@/lib/branch-scope";
import { getPrintBrand, signed, dmy, dmyTimeMer } from "@/lib/print-brand";
import { A5Sheet, PartyMeta, PRINT_TH as th, PRINT_TD as td } from "@/components/print/A5Sheet";

export default async function RxPrint({ params, searchParams }: { params: { id: string }; searchParams: { dt?: string } }) {
  const sb = await printSb("rx", params.id, searchParams?.dt);
  const { scope } = await getScopeCtx();
  let q = sb.from("prescriptions").select("*, customers(*)").eq("id", params.id); if (scope) q = q.eq("branch_id", scope);
  const { data: r } = await q.single();
  if (!r) notFound();
  const brand = await getPrintBrand(sb, r.org_id, r.branch_id);
  const c = r.customers;
  const e = (s: "od" | "os") => ({ sph: signed(r[`${s}_sph`]), cyl: signed(r[`${s}_cyl`]), axis: r[`${s}_axis`] ?? "", va: r[`${s}_va_dist`] ?? "", add: signed(r[`${s}_add`]), vn: r[`${s}_va_near`] ?? "" });
  const R = e("od"), L = e("os");
  const c2 = `${th} w-[11%]`;
  return (
    <A5Sheet brand={brand} title="SPECTACLE PRESCRIPTION" buttonLabel="Print prescription (A5)" signer={r.examined_by}>
      <PartyMeta
        left={<><p>Customer Details :</p><p className="mt-2 text-[10pt]">({c.customer_code}) {c.full_name}</p></>}
        rows={[["Prescription No", r.rx_code], ["Prescription Date", dmyTimeMer(r.created_at ?? r.rx_date)], ["Doctor / Optometrist", r.examined_by || ""]]} />
      <table className="mt-3 w-full text-[9pt]">
        <thead>
          <tr><th className={`${th} w-[11%]`} rowSpan={2}></th><th className={th} colSpan={4}>RIGHT EYE</th><th className={th} colSpan={4}>LEFT EYE</th></tr>
          <tr>{["SPH.", "CYL.", "AXIS", "V/A", "SPH.", "CYL.", "AXIS", "V/A"].map((h, i) => <th key={i} className={c2}>{h}</th>)}</tr>
        </thead>
        <tbody>
          <tr className="text-[10pt]"><td className={`${td} whitespace-nowrap text-left`}>D.V.</td>
            {[R, L].flatMap((x, i) => [x.sph, x.cyl, x.axis, x.va].map((v, j) => <td key={`${i}${j}`} className={`${td} text-center`}>{v}</td>))}</tr>
          <tr className="text-[10pt]"><td className={`${td} whitespace-nowrap text-left`}>N.V. (Add)</td>
            <td className={`${td} text-center`} colSpan={3}>{R.add}</td><td className={`${td} text-center`}>{R.vn}</td>
            <td className={`${td} text-center`} colSpan={3}>{L.add}</td><td className={`${td} text-center`}>{L.vn}</td></tr>
        </tbody>
      </table>
      {(r.pd_far || r.pd_near || r.remarks || r.valid_till) && (
        <p className="mt-2 text-[8.5pt]">
          {(r.pd_far || r.pd_near) && <>PD (far / near) : <b>{r.pd_far ?? "-"} / {r.pd_near ?? "-"} mm</b>&nbsp;&nbsp;</>}
          {r.valid_till && <>Valid till : <b>{dmy(r.valid_till)}</b>&nbsp;&nbsp;</>}
          {r.remarks && <>Remarks : {r.remarks}</>}
        </p>)}
    </A5Sheet>
  );
}
