import { PrintButton } from "@/components/PrintButton";
import type { PrintBrand } from "@/lib/print-brand";

// The one print layout for every customer-facing document: A5 LANDSCAPE
// (210 × 148 mm), black on white, logo box left, centred business block,
// underlined document title, optional barcode, "For <business> (<person>)" foot.
// Long documents flow onto further A5 landscape pages (table headers repeat).
export const PRINT_TH = "border border-black px-1.5 py-[3px] text-center align-middle font-normal";
export const PRINT_TD = "border border-black px-1.5 py-[3px] align-middle";

export function A5Sheet({ brand, title, buttonLabel, barcode, signer, children, footer }: {
  brand: PrintBrand; title: string; buttonLabel?: string; barcode?: React.ReactNode; signer?: string | null;
  children: React.ReactNode; footer?: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-slate-200 py-6 print:bg-white print:py-0">
      <style dangerouslySetInnerHTML={{ __html: `@page{size:A5 landscape;margin:7mm 9mm}
.a5{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.a5 table{border-collapse:collapse}.a5 thead{display:table-header-group}.a5 tr{break-inside:avoid}
@media print{html,body{background:#fff}.a5{width:auto!important;min-height:0!important;padding:0!important;box-shadow:none!important}}` }} />
      <div className="mx-auto mb-4 flex w-[210mm] max-w-full justify-end px-4 print:hidden"><PrintButton label={buttonLabel ?? "Print A5"} /></div>
      <div className="flex justify-center overflow-x-auto px-2 print:block print:p-0">
        <div className="a5 flex min-h-[148mm] w-[210mm] shrink-0 flex-col bg-white px-[9mm] py-[7mm] text-[9pt] leading-tight shadow-xl">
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
              <p className="mt-0.5 text-[9.5pt] font-bold underline">{title}</p>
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
export function PartyMeta({ left, rows }: { left: React.ReactNode; rows: [string, React.ReactNode][] }) {
  return (
    <section className="flex items-start justify-between gap-6">
      <div className="min-w-0 flex-1">{left}</div>
      <div className="shrink-0">{rows.filter(([, v]) => v !== "" && v != null).map(([k, v]) => (
        <p key={k} className="flex gap-2"><span className="w-[34mm] text-right">{k} :</span><b className="min-w-[34mm] font-semibold">{v}</b></p>))}</div>
    </section>
  );
}

export function PaidStamp({ label = "PAID" }: { label?: string }) {
  return (
    <div className="pointer-events-none absolute right-[62mm] top-[28mm] -rotate-6 rounded-full border-[2.5px] border-double border-red-700/70 px-4 py-3 text-[16pt] font-bold tracking-widest text-red-700/70 print:absolute">{label}</div>
  );
}
