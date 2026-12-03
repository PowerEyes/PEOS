import { Pill } from "@poweros/ui";
export type OrderState = { payment_state?: string; production_state?: string; fulfilment_state?: string };
const PAY: Record<string, [string, string]> = { paid: ["paid", "green"], partial: ["part paid", "gold"], unpaid: ["unpaid", "red"] };
const PROD: Record<string, [string, string]> = { done: ["lab done", "green"], in_workshop: ["in workshop", "purple"], in_qc: ["in QC", "purple"], awaiting_lens: ["awaiting lens", "gold"] };
const FUL: Record<string, [string, string]> = { ready_for_handover: ["ready to hand over", "blue"], partial: ["part handed over", "blue"], fulfilled: ["handed over", "green"] };
/** The three order tracks (payment / production / hand-over) as small pills. Hidden states (not required, unfulfilled, cancelled) render nothing. */
export function OrderStatePills({ st, pay = true }: { st?: OrderState | null; pay?: boolean }) {
  if (!st) return null;
  const items = [pay ? PAY[st.payment_state ?? ""] : undefined, PROD[st.production_state ?? ""], FUL[st.fulfilment_state ?? ""]].filter(Boolean) as [string, string][];
  return <span className="inline-flex flex-wrap gap-1">{items.map(([l, t]) => <Pill key={l} tone={t as any}>{l}</Pill>)}</span>;
}
