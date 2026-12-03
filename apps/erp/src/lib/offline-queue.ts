"use client";
// Browser-side queue for sales taken while the connection is down (IndexedDB, no dependencies).
// Safety: each entry carries its own idempotency_key, so replaying after a half-finished sync can never create a duplicate sale.
export type QueueItem = {
  id: string;                       // = payload.idempotency_key
  kind: "sale";
  payload: Record<string, any>;
  label: string;                    // human summary for the conflict screen
  created_at: string;
  status: "pending" | "conflict";
  error?: string;
  attempts: number;
};
const DB = "poweros-offline", STORE = "queue";
const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  return new Promise<T>((res, rej) => { const r = f(db.transaction(STORE, mode).objectStore(STORE)); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
};
export const listQueue = async (): Promise<QueueItem[]> => ((await tx("readonly", (s) => s.getAll())) as QueueItem[]).sort((a, b) => a.created_at.localeCompare(b.created_at));
export const putItem = (i: QueueItem) => tx("readwrite", (s) => s.put(i));
export const removeItem = (id: string) => tx("readwrite", (s) => s.delete(id));
export const emit = () => typeof window !== "undefined" && window.dispatchEvent(new Event("poweros-queue"));

/** True for failures that mean "no connection / server unreachable" (keep queued) as opposed to a business rejection (conflict). */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const m = String((e as any)?.message ?? e ?? "").toLowerCase();
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|aborted/.test(m);
}

/** Only cash (or unpaid) orders and quotations may be taken offline: nothing that needs a live payment gateway. */
export function canQueueOffline(p: any): boolean {
  if (p.kind === "quotation") return true;
  return p.kind === "order" && (!p.payment || p.payment.method === "cash");
}

export async function enqueueSale(payload: Record<string, any>, label: string) {
  const when = new Date();
  const note = `[Offline sale taken ${when.toLocaleString("en-IN")}]`;
  const item: QueueItem = {
    id: String(payload.idempotency_key), kind: "sale", label, created_at: when.toISOString(), status: "pending", attempts: 0,
    payload: { ...payload, notes: payload.notes ? `${payload.notes} ${note}` : note },
  };
  await putItem(item); emit(); return item;
}
