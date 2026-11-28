// Single source of truth for customer-facing order progress.
//
// The old pages disagreed with each other and with the database: they included
// a `processing` status that the sales constraint never allows, and computed
// progress from the current status alone. Orders that skip lab work (frame-only
// orders) were shown as if lab/QE had happened, and statuses such as `sent`,
// `converted` or `rejected` made every step look pending. Progress is derived
// from the sale_events history where possible, with the current status as a
// fallback for databases that have not been backfilled yet.

export const ORDER_STEPS = [
  { key: "draft", label: "Order Placed" },
  { key: "lab_pending", label: "At the Lab" },
  { key: "in_workshop", label: "In Workshop" },
  { key: "qc", label: "Quality Check" },
  { key: "ready", label: "Ready for Pickup" },
  { key: "delivered", label: "Delivered" },
] as const;

export const STATUS_LABEL: Record<string, string> = {
  draft: "Order Placed",
  sent: "Order Placed",
  converted: "Order Placed",
  processing: "Being Prepared",
  lab_pending: "At the Lab",
  in_workshop: "In Workshop",
  qc: "Quality Check",
  ready: "Ready for Pickup",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  rejected: "Rejected",
};

export const STATUS_BADGE: Record<string, string> = {
  delivered: "bg-emerald-500 text-white",
  ready: "bg-emerald-500 text-white",
  shipped: "bg-blue-500 text-white",
  in_workshop: "bg-violet-500 text-white",
  lab_pending: "bg-violet-500 text-white",
  qc: "bg-orange-500 text-white",
  processing: "bg-amber-500 text-white",
  cancelled: "bg-rose-500 text-white",
  rejected: "bg-rose-500 text-white",
  draft: "bg-slate-400 text-white",
  sent: "bg-slate-400 text-white",
  converted: "bg-slate-400 text-white",
};

export const STATUS_BADGE_SOFT: Record<string, string> = {
  delivered: "bg-emerald-50 text-emerald-700",
  ready: "bg-emerald-50 text-emerald-700",
  shipped: "bg-blue-50 text-blue-700",
  in_workshop: "bg-violet-50 text-violet-700",
  lab_pending: "bg-violet-50 text-violet-700",
  qc: "bg-orange-50 text-orange-700",
  processing: "bg-amber-50 text-amber-700",
  cancelled: "bg-rose-50 text-rose-600",
  rejected: "bg-rose-50 text-rose-600",
  draft: "bg-slate-50 text-slate-600",
  sent: "bg-slate-50 text-slate-600",
  converted: "bg-slate-50 text-slate-600",
};

export type OrderEvent = {
  id?: number | string;
  from_status?: string | null;
  to_status?: string | null;
  note?: string | null;
  at?: string | null;
};

export type TimelineStep = {
  key: string;
  label: string;
  reached: boolean;
  done: boolean;
  current: boolean;
  skipped: boolean;
  at: string | null;
};

const LAB_STEPS = new Set(["lab_pending", "in_workshop", "qc"]);
const TERMINAL = new Set(["cancelled", "rejected"]);

export function normalizeStatus(status?: string | null): string {
  const s = (status ?? "").toLowerCase();
  if (s === "sent" || s === "converted") return "draft";
  return s || "draft";
}

export function statusLabel(status?: string | null): string {
  const s = normalizeStatus(status);
  return STATUS_LABEL[s] ?? s.replace(/_/g, " ");
}

export function isTerminalStatus(status?: string | null): boolean {
  return TERMINAL.has(normalizeStatus(status));
}

export function stepRank(key?: string | null): number {
  return ORDER_STEPS.findIndex((s) => s.key === normalizeStatus(key));
}

/**
 * Build the visible timeline from real status events. A step is only marked as
 * reached when an event says so (or it is the current status). Lab steps that
 * a non-lab order never entered are shown as skipped instead of falsely done.
 */
export function buildTimeline(
  status: string | null | undefined,
  events: OrderEvent[] = [],
  needsLab = true,
): TimelineStep[] {
  const current = normalizeStatus(status);
  const reachedAt = new Map<string, string | null>();

  for (const e of events ?? []) {
    const key = normalizeStatus(e.to_status);
    if (stepRank(key) >= 0 && !reachedAt.has(key)) reachedAt.set(key, e.at ?? null);
  }
  if (stepRank(current) >= 0 && !reachedAt.has(current)) reachedAt.set(current, null);

  const currentRank = stepRank(current);
  // Legacy orders may have no event rows at all. In that case the current
  // status is the only evidence, so treat every earlier step as reached.
  if (events.length === 0 && currentRank >= 0) {
    for (let i = 0; i <= currentRank; i += 1) {
      const key = ORDER_STEPS[i].key;
      // A frame-only order never passed through the lab, so don't invent it.
      if (!needsLab && LAB_STEPS.has(key)) continue;
      if (!reachedAt.has(key)) reachedAt.set(key, null);
    }
  }
  const lastReachedRank = ORDER_STEPS.reduce(
    (max, s, i) => (reachedAt.has(s.key) ? Math.max(max, i) : max),
    -1,
  );
  const progressRank = currentRank >= 0 ? currentRank : lastReachedRank;
  const terminal = isTerminalStatus(status);

  return ORDER_STEPS.map((step, i) => {
    const reached = reachedAt.has(step.key);
    const laterReached = ORDER_STEPS.slice(i + 1).some((s) => reachedAt.has(s.key));
    const skipped = !reached && laterReached && LAB_STEPS.has(step.key) && !needsLab;
    return {
      key: step.key,
      label: step.label,
      reached,
      // A terminal order has no "current" step, so the last step it did
      // reach should still read as completed rather than pending.
      done: reached && (progressRank > i || (terminal && progressRank >= i)),
      current: !terminal && current === step.key,
      skipped,
      at: reachedAt.get(step.key) ?? null,
    };
  });
}
