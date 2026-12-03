import { NextResponse } from "next/server";
import { runLifecycleSweep } from "@/lib/lifecycle";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    return NextResponse.json(await runLifecycleSweep());
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Lifecycle sweep failed" }, { status: 500 });
  }
}
