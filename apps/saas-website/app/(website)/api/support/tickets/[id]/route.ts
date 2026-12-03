import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTicketDetail } from "@/lib/support";

export const dynamic = "force-dynamic";
const STATUSES = ["open", "pending", "resolved", "closed"];

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  try {
    const detail = await getTicketDetail(createAdminClient(), session.primaryOrganisationId || "", params.id);
    if (!detail.ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
    return NextResponse.json(detail);
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Could not load ticket" }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const { status } = await req.json().catch(() => ({}));
  if (!STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });

  const admin = createAdminClient();
  const { data: ticket, error } = await admin.from("support_tickets")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", params.id)
    .eq("org_id", session.primaryOrganisationId || "")
    .select("id,status,updated_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  return NextResponse.json({ ok: true, ticket });
}
