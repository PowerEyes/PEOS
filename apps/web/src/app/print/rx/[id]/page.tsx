import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import { PrintButton } from "./print-button";
import { getStoreName, getSiteSettings } from "@/lib/site";
import { supabasePublic } from "@/lib/supabase/server";

export const metadata = { title: "Print Prescription" };

const dStr = (d?: string | null) => { if (!d) return ""; const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(new Date(d)); const g = (t: string) => p.find((q) => q.type === t)?.value; return `${g("day")}-${g("month")}-${g("year")}`; };
const sg = (n: unknown) => (n == null || n === "" ? "" : (Number(n) >= 0 ? "+" : "") + Number(n).toFixed(2));
const f = (n: number | string | null | undefined, digits = 2) =>
  n == null || n === "" ? "—" : Number(n).toFixed(digits);

export default async function PrintRxPage({ params }: { params: { id: string } }) {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  // RLS scopes prescriptions to their owner (see 0019_customer_document_access),
  // so a signed-out visitor is sent to login and a stranger to a 404.
  if (!user) redirect("/login");

  const { data: rx } = await sb
    .from("prescriptions")
    .select(
      "id, rx_code, rx_date, valid_till, examined_by, rx_type, purpose, " +
      "od_sph, od_cyl, od_axis, od_add, od_va_dist, od_va_near, " +
      "os_sph, os_cyl, os_axis, os_add, os_va_dist, os_va_near, " +
      "pd_far, pd_near, remarks, status, " +
      "customers(full_name, phone, customer_code, vision_id)"
    )
    .eq("id", params.id)
    .maybeSingle();

  if (!rx) notFound();
  const r = rx as any;
  const patient = (r.customers ?? null) as any;
  const patientName = patient?.full_name || "Customer";
  const [storeName, site] = await Promise.all([getStoreName(), getSiteSettings()]);
  // Optional branding rows: if the public views don't expose them the sheet simply omits them.
  let logo = "", address = "", email = "";
  try {
    const { data: rows } = await supabasePublic().from("public_site_settings").select("key, value").in("key", ["brand_logo_url", "business_address", "business_email"]);
    for (const x of rows ?? []) { const v = typeof x.value === "string" ? x.value : ""; if (x.key === "brand_logo_url") logo = v; if (x.key === "business_address") address = v; if (x.key === "business_email") email = v; }
    if (!address || !email) {
      const { data: br } = await supabasePublic().from("branches").select("address,email").eq("is_active", true).order("is_default_pickup", { ascending: false }).limit(1).maybeSingle();
      address = address || (typeof br?.address === "string" ? br.address : "");
      email = email || (typeof br?.email === "string" ? br.email : "");
    }
  } catch {}
  const rxNo = r.rx_code ?? `RX-${String(r.id).slice(0, 8).toUpperCase()}`;

  const e = (s: "od" | "os") => ({ sph: sg(r[`${s}_sph`]), cyl: sg(r[`${s}_cyl`]), axis: r[`${s}_axis`] ?? "", va: r[`${s}_va_dist`] ?? "", add: sg(r[`${s}_add`]), vn: r[`${s}_va_near`] ?? "" });
  const R = e("od"), L = e("os");
  const th = "border border-black px-1.5 py-[3px] text-center font-normal";
  const td = "border border-black px-1.5 py-[3px] text-center text-[10pt]";
  const contact = [site.phones.length > 0 && `Phone : ${site.phones.join(", ")}`, email && `Email : ${email}`].filter(Boolean).join(" | ");
  return (
    <div className="min-h-screen bg-slate-200 py-6 print:bg-white print:py-0">
      <style dangerouslySetInnerHTML={{ __html: `@page{size:A5 landscape;margin:7mm 9mm}.a5{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}.a5 table{border-collapse:collapse}@media print{html,body{background:#fff}.a5{width:auto!important;min-height:0!important;padding:0!important;box-shadow:none!important}}` }} />
      <div className="mx-auto mb-4 flex w-[210mm] max-w-full items-center justify-between px-4 print:hidden">
        <Link href="/my/prescriptions" className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700">← Back to prescriptions</Link>
        <PrintButton />
      </div>
      <div className="flex justify-center overflow-x-auto px-2 print:block print:p-0">
        <article className="a5 flex min-h-[148mm] w-[210mm] shrink-0 flex-col bg-white px-[9mm] py-[7mm] text-[9pt] leading-tight shadow-xl">
          <header className="flex items-start gap-3">
            <div className="flex h-[17mm] w-[40mm] shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#2b2b2b] p-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {logo ? <img src={logo} alt={storeName} className="max-h-full max-w-full object-contain" /> : <span className="text-center font-serif text-[11pt] text-white">{storeName}</span>}
            </div>
            <div className="min-w-0 flex-1 text-center">
              <h1 className="text-[17pt] font-bold uppercase leading-none">{storeName}</h1>
              {address && <p className="mt-1 text-[8.5pt]">{address}</p>}
              <p className="text-[8.5pt]">{contact}</p>
              <p className="mt-0.5 text-[9.5pt] font-bold underline">SPECTACLE PRESCRIPTION</p>
            </div>
            <div className="w-[40mm] shrink-0" />
          </header>
          <section className="mt-2 flex items-start justify-between gap-6">
            <div><p>Customer Details :</p><p className="mt-2 text-[10pt] font-semibold">({patient?.customer_code}) {patientName}</p></div>
            <div>{([["Prescription No", rxNo], ["Prescription Date", dStr(r.rx_date)], ["Doctor / Optometrist", r.examined_by ?? ""]] as [string, string][]).filter(([, v]) => v).map(([k, v]) => <p key={k} className="flex gap-2"><span className="w-[34mm] text-right">{k} :</span><b className="min-w-[34mm] font-semibold">{v}</b></p>)}</div>
          </section>
          <table className="mt-3 w-full text-[9pt]">
            <thead>
              <tr><th className={th} rowSpan={2}></th><th className={th} colSpan={4}>RIGHT EYE</th><th className={th} colSpan={4}>LEFT EYE</th></tr>
              <tr>{["SPH.", "CYL.", "AXIS", "V/A", "SPH.", "CYL.", "AXIS", "V/A"].map((h, i) => <th key={i} className={`${th} w-[12%]`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              <tr><td className={td}>D.V.</td>{[R, L].flatMap((x, i) => [x.sph, x.cyl, x.axis, x.va].map((v, j) => <td key={`${i}${j}`} className={td}>{v}</td>))}</tr>
              <tr><td className={td}>N.V. (Add)</td><td className={td} colSpan={3}>{R.add}</td><td className={td}>{R.vn}</td><td className={td} colSpan={3}>{L.add}</td><td className={td}>{L.vn}</td></tr>
            </tbody>
          </table>
          {(r.pd_far || r.pd_near || r.remarks) && <p className="mt-2 text-[8.5pt]">{(r.pd_far || r.pd_near) && <>PD (far / near) : <b>{r.pd_far ?? "-"} / {r.pd_near ?? "-"} mm</b>&nbsp;&nbsp;</>}{r.remarks && <>Remarks : {r.remarks}</>}</p>}
          <footer className="mt-auto pt-3 text-right text-[9pt]"><p>For <b>{storeName}</b></p>{r.examined_by && <p>({r.examined_by})</p>}</footer>
        </article>
      </div>
    </div>
  );
}
