import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
]);

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const orgId = session.primaryOrganisationId;
  if (!orgId) return NextResponse.json({ error: "No active organisation" }, { status: 400 });

  const admin = createAdminClient();
  const { data: ticket } = await admin.from("support_tickets")
    .select("id").eq("id", params.id).eq("org_id", orgId).maybeSingle();
  if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: "Choose a file to attach" }, { status: 400 });
  }
  if (!ALLOWED.has(file.type)) {
    return NextResponse.json({ error: "Use a PNG, JPEG, WebP, GIF, PDF, TXT or CSV file" }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Files must be between 1 byte and 10 MB" }, { status: 400 });
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-120) || "attachment";
  const path = `${orgId}/${params.id}/${randomUUID()}-${safeName}`;
  const { error: uploadError } = await admin.storage
    .from("support-attachments")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) return NextResponse.json({ error: uploadError.message }, { status: 500 });

  const { data, error } = await admin.from("support_attachments").insert({
    ticket_id: params.id,
    org_id: orgId,
    storage_path: path,
    file_name: safeName,
    content_type: file.type,
    size_bytes: file.size,
    uploaded_by: session.user.id,
  }).select("id,file_name,content_type,size_bytes,created_at").maybeSingle();
  if (error) {
    await admin.storage.from("support-attachments").remove([path]);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const { data: signed } = await admin.storage.from("support-attachments").createSignedUrl(path, 3600);
  return NextResponse.json({ ok: true, attachment: { ...data, url: signed?.signedUrl ?? null } }, { status: 201 });
}
