import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** User-triggered starter catalogue import. It inserts nothing until asked and is idempotent. */
export async function POST() {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!session.primaryOrganisationId) return NextResponse.json({ error: "Complete onboarding first" }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("import_starter_catalogue", {
    p_org_id: session.primaryOrganisationId,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const result = (data as any[] | null)?.[0];
  return NextResponse.json({
    ok: true,
    imported: Number(result?.imported ?? 0),
    skipped: Boolean(result?.skipped ?? false),
    message: result?.skipped
      ? "Starter catalogue was already imported."
      : `${Number(result?.imported ?? 0)} starter products added.`,
  });
}
