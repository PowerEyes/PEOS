/**
 * Shared, serializable shapes for the settings control plane. This module is
 * deliberately free of server-only imports so client sections can use its types.
 * All values in the *Row types are already redacted on the server.
 */

export interface SettingsActor {
  userId: string;
  orgId: string;
  role: string;
  name?: string | null;
}

export interface SettingWriteResult {
  error?: string;
  applied?: string[];
  proposed?: string[];
}

export type SettingDiffStatus =
  | "added"
  | "changed"
  | "unchanged"
  | "invalid"
  | "secret"
  | "unknown";

export interface SettingDiffRow {
  key: string;
  label: string;
  status: SettingDiffStatus;
  oldValue: unknown;
  newValue: unknown;
  message?: string;
}

export interface SettingRequestRow {
  id: string;
  key: string;
  label: string;
  proposedValue: unknown;
  requestedBy: string;
  actor: string;
  status: string;
  reason: string | null;
  source: string | null;
  effectiveAt: string | null;
  createdAt: string;
}

export interface SettingHistoryRow {
  id: string;
  at: string;
  area: string;
  action: string;
  key: string;
  oldValue: unknown;
  newValue: unknown;
  actor: string;
  reason: string | null;
  source: string | null;
  effectiveAt: string | null;
  table: string;
  canRollback: boolean;
}

const SOURCE_PREFIX = "[source:";

/** The change-request schema has no source column; keep it in the reason text. */
export function withSource(reason: string | undefined, source: string | undefined): string | null {
  const body = (reason ?? "").trim().slice(0, 1600);
  const tag = (source ?? "").trim().replace(/[[\]]/g, "").slice(0, 40);
  const value = tag ? `${SOURCE_PREFIX}${tag}]${body ? ` ${body}` : ""}` : body;
  return value || null;
}

export function splitReason(reason: unknown): { reason: string | null; source: string | null } {
  const raw = typeof reason === "string" ? reason.trim() : "";
  if (!raw.startsWith(SOURCE_PREFIX)) return { reason: raw || null, source: null };
  const end = raw.indexOf("]", SOURCE_PREFIX.length);
  if (end < 0) return { reason: raw || null, source: null };
  const source = raw.slice(SOURCE_PREFIX.length, end).trim();
  const body = raw.slice(end + 1).trim();
  return { source: source || null, reason: body || null };
}

export function formatSettingValue(value: unknown): string {
  if (value === undefined || value === null) return "—";
  if (typeof value === "string") return value === "" ? '""' : value;
  try {
    const text = JSON.stringify(value);
    return text.length > 240 ? `${text.slice(0, 237)}…` : text;
  } catch {
    return "[unserialisable]";
  }
}
