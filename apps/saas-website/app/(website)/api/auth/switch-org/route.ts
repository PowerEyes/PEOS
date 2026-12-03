import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAuthedClient, setActiveOrgCookie } from "@/lib/session";
import { getAalState } from "@/lib/mfa";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const anon = await createAuthedClient();
  if (!anon) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const aal = await getAalState(anon);
  if (aal.mfaRequired) {
    return NextResponse.json({ error: "Complete multi-factor authentication first" }, { status: 403 });
  }

  const { orgId } = await req.json().catch(() => ({}));
  if (typeof orgId !== "string" || !session.organisations.some((org: any) => org.id === orgId)) {
    return NextResponse.json({ error: "Organisation not available to this account" }, { status: 403 });
  }

  return setActiveOrgCookie(
    NextResponse.json({ ok: true, organisationId: orgId }),
    orgId,
  );
}
