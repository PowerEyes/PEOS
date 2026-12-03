import { supabaseServer } from "@/lib/supabase/server";
import { getScopeCtx } from "@/lib/branch-scope";
import { getPrintBrand, signed, dmy } from "@/lib/print-brand";
import { A5Sheet, PartyMeta, PRINT_TH as th, PRINT_TD as td } from "@/components/print/A5Sheet";

export default async function BuyingList({ searchParams }: { searchParams: { ids?: string } }) {
  const ids = (searchParams.ids ?? "").split(",").filter(Boolean);
  const sb = supabaseServer();
  const { scope } = await getScopeCtx();
  let q = sb.from("lab_orders").select("*").in("id", ids); if (scope) q = q.eq("branch_id", scope);
  const { data } = await q.order("lens_desc");
  const rows = data ?? [];
  const brand = await getPrintBrand(sb, rows[0]?.org_id ?? "00000000-0000-0000-0000-000000000000", rows[0]?.branch_id);
  const e = (l: any, s: string) => `${signed(l[`${s}_sph`]) || "0.00"} / ${signed(l[`${s}_cyl`]) || "0.00"} x ${l[`${s}_axis`] ?? "-"}${l[`${s}_add`] ? ` ${signed(l[`${s}_add`])}` : ""}`;
  return (
    <A5Sheet brand={brand} title="LENS BUYING LIST" buttonLabel="Print buying list (A5)">
      <PartyMeta left={<p>{rows.length} jobs</p>} rows={[["Date", dmy(new Date().toISOString())]]} />
      <table className="mt-2 w-full text-[9pt]">
        <thead><tr><th className={th}>Job</th><th className={th}>Lens</th><th className={th}>Right (SPH / CYL x AXIS)</th><th className={th}>Left</th></tr></thead>
        <tbody>{rows.map((l: any) => <tr key={l.id}><td className={td}>{l.code}</td><td className={td}>{l.lens_desc}{l.lens_details && <span className="block text-[7.5pt]">{l.lens_details}</span>}</td><td className={`${td} text-center`}>{e(l, "od")}</td><td className={`${td} text-center`}>{e(l, "os")}</td></tr>)}</tbody></table>
    </A5Sheet>
  );
}
