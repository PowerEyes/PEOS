import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { deliverPush, pushConfigured } from "@/lib/push";

export const dynamic = "force-dynamic";

/** Admin endpoint to enqueue a push broadcast and immediately attempt delivery. */
export async function POST(req: Request) {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const message = typeof body.body === "string" ? body.body.trim() : "";
  const url = typeof body.url === "string" && body.url.startsWith("/") ? body.url : "/";
  const audience = body.audience === "staff" || body.audience === "customers" ? body.audience : "all";

  if (!title) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 });
  }

  const { data: queued, error } = await sb.rpc("enqueue_org_push_broadcast", {
    p_title: title,
    p_body: message,
    p_url: url,
    p_audience: audience,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  const delivery = pushConfigured()
    ? await deliverPush(100)
    : { sent: 0, failed: 0, dropped: 0, note: "VAPID keys not configured on server; queued in outbox." };

  return NextResponse.json({ queued: Number(queued ?? 0), ...delivery });
}
