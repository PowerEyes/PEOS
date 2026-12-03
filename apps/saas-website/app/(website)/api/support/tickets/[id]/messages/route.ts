import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const message = typeof body.body === "string" ? body.body.trim().slice(0, 5000) : "";
  if (message.length < 2) return NextResponse.json({ error: "Write a message first." }, { status: 400 });

  const admin = createAdminClient();
  const { data: ticket } = await admin.from("support_tickets")
    .select("id,status,subject,priority,sla_due_at").eq("id", params.id).eq("org_id", session.primaryOrganisationId || "").maybeSingle();
  if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });

  const { data: inserted, error } = await admin.from("support_ticket_messages").insert({
    ticket_id: params.id,
    author_id: session.user.id,
    author_name: session.user.fullName || session.user.email,
    body: message,
    is_internal: false,
  }).select("id,body,author_name,is_internal,created_at").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await admin.from("support_tickets")
    .update({ status: "open", updated_at: new Date().toISOString() })
    .eq("id", params.id);

  const supportEmail = process.env.SUPPORT_NOTIFICATION_EMAIL || process.env.SALES_NOTIFICATION_EMAIL;
  if (supportEmail && inserted?.id) {
    await sendEmail({
      to: supportEmail,
      subject: `Reply on ${ticket.priority} ticket: ${ticket.subject}`,
      text: `${session.user.fullName || session.user.email}\n${message}`,
      template: "support_reply_internal",
      context: {
        ticketId: ticket.id,
        ticket_no: ticket.id.slice(0, 8).toUpperCase(),
        authorName: session.user.fullName || session.user.email,
        body: message,
        platformUrl: (process.env.NEXT_PUBLIC_ERP_URL || "http://localhost:3001").replace(/\/$/, ""),
      },
      idempotencyKey: `support-message:${inserted.id}:internal`,
    }).catch(() => undefined);
  }

  return NextResponse.json({ ok: true, message: inserted, slaDueAt: ticket.sla_due_at ?? null });
}
