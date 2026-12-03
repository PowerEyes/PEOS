"use server";
import { supabaseServer } from "@/lib/supabase/server";
import { DOCS, type DocType } from "@/lib/doclinks";

type Gate = "ok" | "opted_out" | "no_consent" | "unknown";
const PURPOSES = ["transactional", "reminder", "marketing"];

// The customer is taken from the explicit id, or resolved from the document being sent (RLS decides what staff may read).
async function resolveCustomer(customerId?: string, doc?: { type: DocType; id: string }): Promise<string | null> {
  if (customerId && /^[0-9a-f-]{36}$/i.test(customerId)) return customerId;
  if (!doc || !DOCS[doc.type] || !/^[0-9a-f-]{36}$/i.test(doc.id)) return null;
  const cfg = DOCS[doc.type];
  const { data } = await supabaseServer().from(cfg.table).select(cfg.select).eq("id", doc.id).maybeSingle();
  const r: any = data; return r?.customer_id ?? r?.sales?.customer_id ?? null;
}

export async function checkMessageGate(i: { customerId?: string; doc?: { type: DocType; id: string }; purpose: string }): Promise<{ gate: Gate; customerId: string | null }> {
  if (!PURPOSES.includes(i.purpose)) return { gate: "unknown", customerId: null };
  const customerId = await resolveCustomer(i.customerId, i.doc);
  if (!customerId) return { gate: i.purpose === "marketing" ? "no_consent" : "unknown", customerId: null };   // cannot verify → marketing stays blocked
  const { data, error } = await supabaseServer().rpc("message_gate", { p_customer: customerId, p_purpose: i.purpose });
  if (error || !data) return { gate: i.purpose === "marketing" ? "no_consent" : "unknown", customerId };
  return { gate: data as Gate, customerId };
}

/** Staff records that the customer agreed in person / in writing. The database trigger writes the dated consent history. */
export async function recordInStoreConsent(customerId: string): Promise<{ ok?: true; error?: string }> {
  const { error } = await supabaseServer().from("customers").update({ whatsapp_opt_in: true, whatsapp_opt_in_at: new Date().toISOString() }).eq("id", customerId);
  return error ? { error: error.message } : { ok: true };
}

export async function logMessageSend(customerId: string, purpose: string, templateKey: string): Promise<{ ok?: true; error?: string }> {
  const { error } = await supabaseServer().rpc("log_message_send", { p_customer: customerId, p_purpose: purpose, p_template: templateKey || null });
  return error ? { error: error.message } : { ok: true };
}
