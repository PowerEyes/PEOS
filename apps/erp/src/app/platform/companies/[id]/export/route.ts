import { NextResponse } from "next/server";
import { getPlatformUser, requirePlatformRole } from "@/lib/platform-guard";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { buildSnapshot } from "@/lib/backup";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Full data export for one company (super_admin only). Marks the export as done so offboarding can proceed. */
export async function GET(_: Request, { params }: { params: { id: string } }) {
  const pu = await getPlatformUser();
  if (!requirePlatformRole(pu, ["super_admin"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const admin = supabaseAdmin();
  const { data: org } = await admin.from("organizations").select("name").eq("id", params.id).maybeSingle();
  if (!org) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const { gz, counts } = await buildSnapshot(params.id);
    await admin.rpc("confirm_org_export", { p_org: params.id });
    await admin.from("platform_audit_logs").insert({ actor_id: pu!.user_id, action: "org.data_exported", target_type: "organization", target_id: params.id, metadata: { tables: Object.keys(counts).length, rows: Object.values(counts).reduce((a, b) => a + b, 0) } });
    const safe = org.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 40);
    return new NextResponse(gz, { headers: { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="${safe}-export-${new Date().toISOString().slice(0, 10)}.json.gz"`, "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}
