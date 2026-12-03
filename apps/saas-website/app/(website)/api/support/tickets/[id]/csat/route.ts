import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const orgId = session.primaryOrganisationId;
  if (!orgId) return NextResponse.json({ error: "No active organisation" }, { status: 400 });

  const body = await req.json().catch(() => ({}));
  const rating = Number(body.rating);
  const comment = String(body.comment ?? "").trim().slice(0, 1000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "Choose a rating from 1 to 5" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: ticket } = await admin.from("support_tickets")
    .select("id,status").eq("id", params.id).eq("org_id", orgId).maybeSingle();
  if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  if (!["resolved", "closed"].includes(ticket.status)) {
    return NextResponse.json({ error: "Feedback is available after the ticket is resolved" }, { status: 409 });
  }

  // One response per ticket; resubmitting updates the customer's own feedback.
  const { data, error } = await admin.from("support_ticket_csat")
    .upsert({ ticket_id: params.id, org_id: orgId, rating, comment: comment || null })
    .select("ticket_id,rating,comment,created_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, csat: data });
}
