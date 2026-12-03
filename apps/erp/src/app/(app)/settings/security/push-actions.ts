"use server";
import { supabaseServer } from "@/lib/supabase/server";

export async function savePushSubscription(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent: string): Promise<{ ok?: true; error?: string }> {
  if (!sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth) return { error: "Invalid subscription." };
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: "Not signed in." };
  // Re-subscribing from the same browser replaces the row (the endpoint is unique per browser).
  await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  const { error } = await sb.from("push_subscriptions").insert({ user_id: user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: userAgent.slice(0, 200) });
  return error ? { error: error.message } : { ok: true };
}
export async function removePushSubscription(endpoint: string): Promise<{ ok?: true; error?: string }> {
  const { error } = await supabaseServer().from("push_subscriptions").delete().eq("endpoint", endpoint);
  return error ? { error: error.message } : { ok: true };
}
