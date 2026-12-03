import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { serviceDb } from "@/lib/db";
import { sendEmail } from "@/lib/email";
export const dynamic = "force-dynamic";

type Due = { org_id: string; org_name: string; kind: string; ref: string; emails: string[]; ends_at: string | null };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "soon");

export function reminderText(d: Due, billingUrl: string): { subject: string; text: string } {
  const sign = `\n\nManage your subscription: ${billingUrl}\n\n— PowerOS`;
  switch (d.kind) {
    case "trial_3d": return { subject: `Your PowerOS trial ends on ${when(d.ends_at)}`, text: `Hi,\n\nThe free trial for ${d.org_name} ends on ${when(d.ends_at)}. Choose a plan before then to keep creating sales, orders and customers without interruption.${sign}` };
    case "trial_1d": return { subject: "Your PowerOS trial ends tomorrow", text: `Hi,\n\nThe free trial for ${d.org_name} ends tomorrow. After that your data stays safe and readable, but new entries are paused until you choose a plan.${sign}` };
    case "trial_expired": return { subject: "Your PowerOS trial has ended", text: `Hi,\n\nThe trial for ${d.org_name} has ended. Your data is safe and you can still view and export it. Choose a plan to start working again.${sign}` };
    case "past_due": return { subject: "Payment needed to keep PowerOS active", text: `Hi,\n\nWe could not renew the subscription for ${d.org_name}. Please pay the open invoice${d.ends_at ? ` by ${when(d.ends_at)}` : ""} to avoid a pause in service.${sign}` };
    case "past_due_d3": return { subject: "Reminder: your PowerOS payment is still pending", text: `Hi,\n\nThe renewal for ${d.org_name} is still unpaid. Please pay the open invoice${d.ends_at ? ` before ${when(d.ends_at)}` : ""} to keep the account running.${sign}` };
    case "past_due_d7": return { subject: "Final reminder: PowerOS payment overdue", text: `Hi,\n\nThe renewal for ${d.org_name} is a week overdue. The account will be paused${d.ends_at ? ` after ${when(d.ends_at)}` : " soon"} unless the invoice is paid. Your data stays safe and exportable.${sign}` };
    default: return { subject: "Last days before PowerOS is paused", text: `Hi,\n\nThe grace period for ${d.org_name} ends on ${when(d.ends_at)}. Pay the open invoice before then to keep the account active.${sign}` };
  }
}

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET || "";
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(got), b = Buffer.from(secret);
  return secret.length >= 16 && a.length === b.length && timingSafeEqual(a, b);
}

/** Call daily (e.g. Vercel Cron / GitHub Actions) with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const db = serviceDb();
  const { data, error } = await db.rpc("due_billing_reminders");
  if (error) return NextResponse.json({ error: "Could not load reminders" }, { status: 500 });
  const erp = (process.env.NEXT_PUBLIC_ERP_URL || "").replace(/\/$/, "");
  let sent = 0, failed = 0;
  for (const d of (data ?? []) as Due[]) {
    if (!d.emails?.length) continue;
    const { subject, text } = reminderText(d, `${erp}/subscription`);
    try {
      for (const to of d.emails) await sendEmail({ to, subject, text, kind: "billing_reminder", orgId: d.org_id });
      await db.rpc("mark_billing_reminder", { p_org: d.org_id, p_kind: d.kind, p_ref: d.ref });   // only after every send succeeded
      sent++;
    } catch { failed++; }
  }
  await db.rpc("prune_email_log", { p_days: 90 });   // email-log retention
  return NextResponse.json({ ok: true, sent, failed });
}
