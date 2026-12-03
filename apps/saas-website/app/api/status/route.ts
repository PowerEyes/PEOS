import { NextResponse } from "next/server";
import { getSystemStatus } from "@/lib/status";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getSystemStatus(), {
    headers: { "Cache-Control": "no-store" },
  });
}
