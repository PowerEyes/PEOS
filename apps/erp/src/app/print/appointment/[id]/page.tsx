import { notFound } from "next/navigation";
import { printSb } from "@/lib/doclinks";
import { getScopeCtx } from "@/lib/branch-scope";
import { getPrintBrand, dmy } from "@/lib/print-brand";
import { A5Sheet, PartyMeta } from "@/components/print/A5Sheet";

export default async function ApptPrint({ params, searchParams }: { params: { id: string }; searchParams: { dt?: string } }) {
  const sb = await printSb("appointment", params.id, searchParams?.dt);
  const { scope } = await getScopeCtx();
  let q = sb.from("appointments").select("*, customers(full_name, customer_code)").eq("id", params.id); if (scope) q = q.eq("branch_id", scope);
  const { data: a } = await q.single();
  if (!a) notFound();
  const brand = await getPrintBrand(sb, a.org_id, a.branch_id);
  return (
    <A5Sheet brand={brand} title="APPOINTMENT CONFIRMATION" buttonLabel="Print slip (A5)">
      <PartyMeta left={<><p>Customer:</p><p className="mt-1.5 text-[10pt] font-semibold">({a.customers?.customer_code}) {a.customers?.full_name}</p></>}
        rows={[["Appointment For", a.appt_type], ["Date", dmy(a.appt_date)], ["Time", String(a.appt_time).slice(0, 5)], ["Branch", brand.branchName]]} />
      <p className="mt-6 text-[10pt]">Your appointment is booked. Please carry your previous prescription and glasses, if any.</p>
    </A5Sheet>
  );
}
