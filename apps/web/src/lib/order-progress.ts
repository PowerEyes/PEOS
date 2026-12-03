export type OrderProgress = { payment_state?: string; production_state?: string; fulfilment_state?: string };
/** Customer-friendly wording for the three order tracks. Returns short phrases, in the order a customer cares about. */
export function progressPhrases(p?: OrderProgress | null): { text: string; tone: "ok" | "wait" | "info" }[] {
  if (!p) return [];
  const out: { text: string; tone: "ok" | "wait" | "info" }[] = [];
  if (p.fulfilment_state === "fulfilled") return [{ text: "Handed over", tone: "ok" }];
  if (p.fulfilment_state === "cancelled") return [];
  if (p.production_state === "awaiting_lens") out.push({ text: "Waiting for your lenses", tone: "wait" });
  else if (p.production_state === "in_workshop") out.push({ text: "Lenses being made and fitted", tone: "info" });
  else if (p.production_state === "in_qc") out.push({ text: "Final quality check", tone: "info" });
  else if (p.production_state === "done") out.push({ text: "Glasses made", tone: "ok" });
  if (p.payment_state === "partial") out.push({ text: "Balance payable at pickup", tone: "wait" });
  else if (p.payment_state === "unpaid") out.push({ text: "Payment due", tone: "wait" });
  if (p.fulfilment_state === "partial") out.push({ text: "Partly handed over", tone: "info" });
  else if (p.fulfilment_state === "ready_for_handover") out.push({ text: p.payment_state === "paid" ? "Ready for pickup" : "Ready — pay the balance to collect", tone: "ok" });
  return out;
}
export const TONE_CLS = { ok: "bg-emerald-50 text-emerald-700", wait: "bg-amber-50 text-amber-700", info: "bg-sky-50 text-sky-700" } as const;
