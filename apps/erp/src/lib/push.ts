import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const pushConfigured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

/** Delivers the queued notifications (called by the cron route). Dead endpoints (404/410) are removed; other failures retry up to 3 times. */
export async function deliverPush(limit = 100): Promise<{ sent: number; failed: number; dropped: number }> {
  if (!pushConfigured()) return { sent: 0, failed: 0, dropped: 0 };
  // @ts-expect-error web-push has no bundled .d.ts in this workspace
  const webpush: any = (await import("web-push")).default;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:support@poweros.app", process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  const db = supabaseAdmin();
  const { data: batch } = await db.rpc("claim_push_batch", { p_limit: limit });
  let sent = 0, failed = 0, dropped = 0;
  const okIds = new Set<number>();
  for (const m of (batch ?? []) as any[]) {
    try {
      await webpush.sendNotification({ endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } }, JSON.stringify({ title: m.title, body: m.body, url: m.url || "/" }), { TTL: 3600 });
      okIds.add(m.id); sent++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) { await db.rpc("drop_push_subscription", { p_sub: m.sub_id }); dropped++; }
      else { failed++; await db.rpc("finish_push", { p_id: m.id, p_ok: false, p_error: String(e?.message ?? e) }); }
    }
  }
  for (const id of Array.from(okIds)) await db.rpc("finish_push", { p_id: id, p_ok: true });
  await db.rpc("prune_push_outbox");
  return { sent, failed, dropped };
}
