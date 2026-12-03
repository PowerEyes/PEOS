import type { ReactNode } from "react";

export const COMPANY = process.env.NEXT_PUBLIC_COMPANY_NAME || "PowerOS";
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@poweros.example";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <div><h1 className="text-3xl font-bold text-navy-900">{title}</h1><p className="mt-1 text-sm text-slate-500">Last updated {updated}</p></div>
      <div className="space-y-5 text-sm leading-7 text-slate-700 [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-navy-900 [&_ul]:list-disc [&_ul]:pl-5">{children}</div>
    </div>
  );
}
