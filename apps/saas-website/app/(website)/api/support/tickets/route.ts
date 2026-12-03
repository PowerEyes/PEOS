import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTickets } from "@/lib/support";
import { sendEmail } from "@/lib/email";

export const dynamic = "force-dynamic";

const PRIORITIES = ["low", "normal", "high", "urgent"];

export async function GET() {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!session.primaryOrganisationId) return NextResponse.json({ tickets: [] });
  try {
    return NextResponse.json({ tickets: await getTickets(createAdminClient(), session.primaryOrganisationId) });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Could not load tickets" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!session.primaryOrganisationId) return NextResponse.json({ error: "Complete onboarding first" }, { status: 400 });

  const body = await req.json().catch(() => ({}));
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 160) : "";
  const message = typeof body.body === "string" ? body.body.trim().slice(0, 5000) : "";
  const priority = PRIORITIES.includes(body.priority) ? body.priority : "normal";
  if (subject.length < 5 || message.length < 10) {
    return NextResponse.json({ error: "Add a subject and a short description (at least 10 characters)." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: ticket, error } = await admin.from("support_tickets").insert({
    org_id: session.primaryOrganisationId,
    created_by: session.user.id,
    subject,
    body: message,
    priority,
    status: "open",
  }).select("id,subject,status,priority,sla_due_at,created_at,updated_at").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const insertedMessage = await admin.from("support_ticket_messages").insert({
    ticket_id: ticket!.id,
    author_id: session.user.id,
    author_name: session.user.fullName || session.user.email,
    body: message,
    is_internal: false,
  }).select("id").maybeSingle();

  // SLA clocks are set by database triggers. Emails are queued durably and are
  // idempotent so a retried form submit cannot notify the team twice.
  const responseWindow = priority === "urgent" ? "1 hour" : priority === "high" ? "4 hours" : priority === "low" ? "3 days" : "one business day";
  const platformUrl = (process.env.NEXT_PUBLIC_ERP_URL || "http://localhost:3001").replace(/\/$/, "");
  const { data: org } = await admin.from("organizations").select("name").eq("id", session.primaryOrganisationId).maybeSingle();
  const ticketNo = ticket!.id.slice(0, 8).toUpperCase();
  const customerName = session.user.fullName || session.user.email;
  const jobs: Promise<unknown>[] = [];
  const supportEmail = process.env.SUPPORT_NOTIFICATION_EMAIL || process.env.SALES_NOTIFICATION_EMAIL;
  if (supportEmail) {
    jobs.push(sendEmail({
      to: supportEmail,
      subject: `New ${priority} support ticket: ${ticket!.subject}`,
      text: `${org?.name || session.primaryOrganisationId} · ${customerName}\n${message}`,
      template: "support_new",
      context: { ticketId: ticket!.id, ticket_no: ticketNo, company: org?.name, subject: ticket!.subject, priority, body: message, platformUrl },
      idempotencyKey: `support:${ticket!.id}:new`,
    }));
  }
  jobs.push(sendEmail({
    to: session.user.email,
    subject: `Support request received (${ticketNo})`,
    text: `Hello ${customerName}, we have your support request “${ticket!.subject}” and will respond within ${responseWindow}.`,
    template: "support_ack",
    context: { ticketId: ticket!.id, ticket_no: ticketNo, fullName: customerName, subject: ticket!.subject, responseWindow },
    idempotencyKey: `support:${ticket!.id}:ack`,
  }));
  await Promise.allSettled(jobs);

  return NextResponse.json({ ok: true, ticket: { ...ticket, messageCount: 1, lastMessageAt: ticket!.created_at, slaDueAt: (ticket as any)?.sla_due_at ?? null, messageId: insertedMessage.data?.id ?? null } });
}
