import Link from "next/link";
import { getSystemStatus, type StatusLevel } from "@/lib/status";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = pageMetadata({
  title: "System status",
  description: "Live availability of PowerOS database, authentication and email services.",
  path: "/status",
});

const tone: Record<StatusLevel, string> = {
  operational: "bg-emerald-100 text-emerald-800 border-emerald-200",
  degraded: "bg-amber-100 text-amber-800 border-amber-200",
  down: "bg-rose-100 text-rose-800 border-rose-200",
};

export default async function StatusPage() {
  const report = await getSystemStatus();

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-14 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-700">Transparency</p>
          <h1 className="mt-2 text-3xl font-bold text-navy-900">System status</h1>
          <p className="mt-2 text-sm text-slate-600">
            Live checks run on every request. Updated {new Date(report.updatedAt).toLocaleString("en-IN")}.
          </p>
        </div>

        <div className={`rounded-xl border p-5 ${tone[report.status]}`}>
          <p className="text-sm font-semibold uppercase tracking-wide">
            {report.status === "operational" ? "All systems operational" : report.status === "degraded" ? "Partial degradation" : "Service disruption"}
          </p>
          <p className="mt-1 text-sm">
            {report.status === "operational"
              ? "Billing, authentication and email delivery are reachable."
              : "Check the individual services below. The customer portal remains available for billing."}
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {report.checks.map((check) => (
            <div key={check.name} className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 last:border-0">
              <div>
                <p className="font-medium text-navy-900">{check.name}</p>
                <p className="text-xs text-slate-500">{check.detail}</p>
              </div>
              <div className="text-right">
                <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${tone[check.status]}`}>
                  {check.status}
                </span>
                {typeof check.latencyMs === "number" && (
                  <p className="mt-1 text-[11px] text-slate-400">{check.latencyMs} ms</p>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/help" className="rounded-lg border border-slate-300 bg-white px-4 py-2 hover:bg-slate-50">Visit help centre</Link>
          <Link href="/contact" className="rounded-lg bg-navy-900 px-4 py-2 text-white hover:bg-navy-800">Report an issue</Link>
        </div>
      </div>
    </main>
  );
}
