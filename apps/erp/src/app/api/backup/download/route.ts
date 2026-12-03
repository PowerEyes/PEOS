import { NextResponse } from "next/server";
import { adminCtx } from "@/lib/admin-guard";
import { buildSnapshot } from "@/lib/backup";
import { supabaseAdmin } from "@/lib/supabase/admin";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET() {
  const a = await adminCtx();
  if (!a) return NextResponse.json({ error: "Owner or admin access required" }, { status: 403 });
  // A full export is heavy and sensitive: at most 3 per hour per company, and every download is recorded.
  const db = supabaseAdmin();
  const { data: allowed } = await db.rpc("rate_limit_hit", { p_key: `export:${a.orgId}`, p_limit: 3, p_window_secs: 3600 });
  if (allowed === false) return NextResponse.json({ error: "Too many exports. Try again in an hour." }, { status: 429 });
  try {
    const { gz, counts } = await buildSnapshot(a.orgId);
    await db.from("data_export_log").insert({ org_id: a.orgId, user_id: a.user.id, tables: Object.keys(counts).length, row_count: Object.values(counts).reduce((x, y) => x + y, 0) });
    return new NextResponse(gz, { headers: { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="poweros-backup-${new Date().toISOString().slice(0, 10)}.json.gz"`, "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Backup could not be created." }, { status: 500 }); }
}
