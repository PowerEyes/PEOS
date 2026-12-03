import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { deliverPush } from "@/lib/push";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
// Runs every few minutes (Vercel Cron sends "Authorization: Bearer $CRON_SECRET"). Closed when no secret is configured.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET, got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  if (!secret || got.length !== want.length || !timingSafeEqual(Buffer.from(got), Buffer.from(want))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await deliverPush());
}
