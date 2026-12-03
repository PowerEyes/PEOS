"use server";
import { supabaseServer } from "@/lib/supabase/server";

/** Audit trail for queued sales (what the owner sees in "Recent sync history"). Best-effort: never blocks the sync itself. */
export async function logOfflineOutcome(i: { key: string; label: string; status: "synced" | "failed"; error?: string; entityId?: string; payload: any }) {
  try {
    const sb = supabaseServer();
    const { data: org } = await sb.rpc("current_org");
    if (!org) return;
    const summary = { label: i.label, kind: i.payload?.kind, lines: Array.isArray(i.payload?.lines) ? i.payload.lines.length : 0 };   // no customer data copied
    await sb.from("offline_transactions").insert({ org_id: org, entity: "sale", entity_id: i.entityId ?? null, payload: { key: i.key, ...summary }, status: i.status, attempts: 1, last_error: i.error ?? null, synced_at: i.status === "synced" ? new Date().toISOString() : null });
  } catch { /* ignore */ }
}
