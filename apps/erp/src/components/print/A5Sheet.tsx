import { PrintButton } from "@/components/PrintButton";
import type { PrintBrand } from "@/lib/print-brand";

// The one print layout for every customer-facing document: A5 LANDSCAPE
// (210 × 148 mm), black on white, logo box left, centred business block,
// underlined document title, optional barcode, "For <business> (<person>)" foot.
// Long documents flow onto further A5 landscape pages (table headers repeat).
export const PRINT_TH = "border border-black px-1.5 py-[3px] text-center align-middle font-normal";
export const PRINT_TD = "border border-black px-1.5 py-[3px] align-middle";

export function A5Sheet({ brand, title, buttonLabel, barcode, signer, children, footer, underlineTitle }: {
  brand: PrintBrand; title: string; buttonLabel?: string; barcode?: React.ReactNode; signer?: string | null;
  children: React.ReactNode; footer?: React.ReactNode; underlineTitle?: boolean;
}) {
  return (
    <div className="min-h-screen bg-slate-200 py-6 print:bg-white print:py-0">
      <style dangerouslySetInnerHTML={{ __html: `@page{size:A5 landscape;margin:7mm 9mm}
.a5{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.a5 table{border-collapse:collapse}.a5 thead{display:table-header-group}.a5 tr{break-inside:avoid}
@media print{html,body{background:#fff}.a5{width:auto!important;min-height:0!important;padding:0!important;box-shadow:none!important}}` }} />
      <div className="mx-auto mb-4 flex w-[210mm] max-w-full justify-end px-4 print:hidden"><PrintButton label={buttonLabel ?? "Print A5"} /></div>
      <div className="flex justify-center overflow-x-auto px-2 print:block print:p-0">
        <div className="a5 relative flex min-h-[148mm] w-[210mm] shrink-0 flex-col bg-white px-[9mm] py-[7mm] text-[9pt] leading-tight shadow-xl">
          <header className="relative flex items-start gap-3">
            <div className="flex h-[17mm] w-[40mm] shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#2b2b2b] p-1">
              {brand.logo
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={brand.logo} alt={brand.name} className="max-h-full max-w-full object-contain" />
                : <span className="text-center font-serif text-[11pt] text-white">{brand.name}</span>}
            </div>
            <div className="min-w-0 flex-1 text-center">
              <h1 className="text-[17pt] font-bold uppercase leading-none">{brand.name}</h1>
              {brand.address && <p className="mt-1 text-[8.5pt]">{brand.address}</p>}
              <p className="text-[8.5pt]">{[brand.phone && `Phone : ${brand.phone}`, brand.email && `Email : ${brand.email}`].filter(Boolean).join(" | ")}</p>
              <p className={`mt-0.5 text-[9.5pt] font-bold ${underlineTitle === false ? "" : "underline"}`}>{title}</p>
            </div>
            <div className="w-[40mm] shrink-0">{barcode}</div>
          </header>
          <div className="mt-2 flex-1">{children}</div>
          <footer className="mt-2 break-inside-avoid text-right text-[9pt]">
            {footer}
            <p>For <b>{brand.name}</b></p>{signer && <p>({signer})</p>}
          </footer>
        </div>
      </div>
    </div>
  );
}

/** Left "label : value" block + right meta rows, as on the reference design. */
export function PartyMeta({ left, rows, rightTop }: { left: React.ReactNode; rows: [string, React.ReactNode][]; rightTop?: React.ReactNode }) {
  return (
    <section className="relative flex items-start justify-between gap-6">
      <div className="min-w-0 flex-1">{left}</div>
      <div className="shrink-0">
        {rightTop}
        {rows.filter(([, v]) => v !== "" && v != null).map(([k, v]) => (
          <p key={k} className="flex gap-2"><span className="w-[34mm] text-right">{k} :</span><span className="min-w-[34mm]">{v}</span></p>))}
      </div>
    </section>
  );
}

/** Round rubber stamp: company name round the rim, "PAID" across the middle. */
export function PaidStamp({ label = "PAID", name = "", sub = "" }: { label?: string; name?: string; sub?: string }) {
  const red = "rgba(190,30,30,0.55)";
  return (
    <div className="pointer-events-none absolute right-[44mm] top-[39mm] -rotate-[16deg] print:absolute" aria-hidden>
      <svg viewBox="0 0 160 160" className="h-[36mm] w-[36mm]" fill="none" stroke={red}>
        <defs>
          <path id="paid-stamp-top" d="M 34,80 A 46,46 0 0 1 126,80" />
          <path id="paid-stamp-bot" d="M 42,80 A 38,38 0 0 0 118,80" />
        </defs>
        <circle cx="80" cy="80" r="74" strokeWidth="4" />
        <circle cx="80" cy="80" r="66" strokeWidth="1.5" />
        {name && (
          <text stroke="none" fill={red} fontSize="13" fontWeight="700" letterSpacing="1.4" textAnchor="middle">
            <textPath href="#paid-stamp-top" startOffset="50%">{name.toUpperCase()}</textPath>
          </text>)}
        {sub && (
          <text stroke="none" fill={red} fontSize="10" letterSpacing="1.6" textAnchor="middle">
            <textPath href="#paid-stamp-bot" startOffset="50%">{sub.toUpperCase()}</textPath>
          </text>)}
        <text x="80" y="93" stroke="none" fill={red} fontSize="34" fontWeight="700" letterSpacing="3" textAnchor="middle">{label}</text>
      </svg>
    </div>
  );
}
