import { serviceDb } from "@/lib/db";

async function sendEmailRaw(payload: {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  template?: string;
  context?: Record<string, unknown>;
}) {
  const base = process.env.EMAIL_SERVICE_URL;
  if (!base) throw new Error("EMAIL_SERVICE_URL is not configured");

  const response = await fetch(`${base.replace(/\/$/, "")}/send`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.EMAIL_SERVICE_TOKEN || ""}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Email service returned ${response.status}`);
  }
  return response.json();
}

/** Sends an email and records the outcome in email_log (best-effort; logging never blocks or breaks sending). */
export async function sendEmail(payload: Parameters<typeof sendEmailRaw>[0] & { kind?: string; orgId?: string }) {
  const { kind, orgId, ...mail } = payload;
  const log = async (status: "sent" | "failed", error?: string) => {
    try { await serviceDb().from("email_log").insert({ to_email: mail.to, subject: mail.subject.slice(0, 300), kind: kind ?? null, org_id: orgId ?? null, status, error: error ? error.slice(0, 300) : null }); } catch { /* logging must never break sending */ }
  };
  try { const r = await sendEmailRaw(mail); await log("sent"); return r; }
  catch (e: any) { await log("failed", String(e?.message ?? e)); throw e; }
}
