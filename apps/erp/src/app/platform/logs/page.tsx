import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requirePlatform } from "@/lib/platform-guard";
import { ReplayButton } from "./replay-button";
export const dynamic = "force-dynamic";

const WH = ["failed", "processed", "ignored", "received"];
export default async function PlatformLogs({ searchParams }: { searchParams: { tab?: string; status?: string } }) {
  const pu = await requirePlatform();
  const admin = supabaseAdmin();
  const tab = searchParams.tab === "email" ? "email" : "webhooks";
  const status = WH.includes(searchParams.status ?? "") ? searchParams.status! : "";
  const canReplay = ["super_admin", "billing"].includes(pu.platform_role);
  let rows: any[] = [];
  if (tab === "webhooks") {
    let q = admin.from("payment_webhook_events").select("*").order("received_at", { ascending: false }).limit(200);
    if (status) q = q.eq("status", status);
    rows = (await q).data ?? [];
  } else {
    let q = admin.from("email_log").select("*").order("created_at", { ascending: false }).limit(200);
    if (status === "failed") q = q.eq("status", "failed");
    rows = (await q).data ?? [];
  }
  const tabCls = (t: string) => `rounded px-3 py-1 ${t === tab ? "bg-gold-500 text-slate-900" : "bg-slate-800 text-slate-300"}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <h2 className="mr-3 text-2xl font-semibold">Logs</h2>
        <Link href="/platform/logs" className={tabCls("webhooks")}>Payment webhooks</Link>
        <Link href="/platform/logs?tab=email" className={tabCls("email")}>Emails</Link>
        <span className="ml-auto flex gap-2">
          <Link href={`/platform/logs?tab=${tab}`} className="text-slate-400 hover:text-white">All</Link>
          <Link href={`/platform/logs?tab=${tab}&status=failed`} className="text-rose-400 hover:underline">Failed only</Link>
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-xs text-slate-400"><tr>
            {tab === "webhooks" ? <><th className="p-2">Received</th><th>Event</th><th>Status</th><th>Error</th><th></th></> : <><th className="p-2">Sent</th><th>To</th><th>Subject</th><th>Status</th><th>Error</th></>}
          </tr></thead>
          <tbody>
            {rows.map((r) => tab === "webhooks" ? (
              <tr key={r.id} className="border-t border-slate-800">
                <td className="p-2 whitespace-nowrap text-slate-400">{new Date(r.received_at).toLocaleString("en-IN")}</td>
                <td>{r.event_type ?? "—"} <span className="text-xs text-slate-500">{r.provider}</span></td>
                <td className={r.status === "failed" ? "text-rose-400" : r.status === "processed" ? "text-emerald-400" : "text-slate-400"}>{r.status}</td>
                <td className="max-w-xs truncate text-xs text-slate-400" title={r.error ?? ""}>{r.error ?? ""}</td>
                <td>{canReplay && r.status === "failed" && r.provider === "razorpay_saas" && <ReplayButton eventId={r.event_id} />}</td>
              </tr>
            ) : (
              <tr key={r.id} className="border-t border-slate-800">
                <td className="p-2 whitespace-nowrap text-slate-400">{new Date(r.created_at).toLocaleString("en-IN")}</td>
                <td>{r.to_email}</td><td className="max-w-xs truncate">{r.subject}</td>
                <td className={r.status === "failed" ? "text-rose-400" : "text-emerald-400"}>{r.status}</td>
                <td className="max-w-xs truncate text-xs text-slate-400" title={r.error ?? ""}>{r.error ?? ""}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="p-4 text-slate-500">Nothing logged.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">{tab === "webhooks" ? "Only payment ids are kept for replay — no card or customer data. A replay re-checks the payment with Razorpay before settling." : "Email logs are kept for 90 days. Only emails sent by the website (signup, reset, billing reminders) are logged."}</p>
    </div>
  );
}
