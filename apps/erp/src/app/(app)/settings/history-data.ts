import { canonicalSettingKey, type SettingDefinition } from "@poweros/settings";
import {
  isSecretSettingKey,
  redactSettingValue,
} from "@/lib/settings-catalog";
import {
  splitReason,
  type SettingHistoryRow,
  type SettingRequestRow,
} from "./governance";

const SETTINGS_TABLES = [
  "org_settings",
  "branch_settings",
  "user_preferences",
  "setting_change_requests",
  "organizations",
  "branches",
  "message_templates",
  "loyalty_rules",
  "crm_settings",
  "org_domains",
  "role_permissions",
  "platform_settings",
];

const AREA_LABELS: Record<string, string> = {
  org_settings: "Settings",
  branch_settings: "Branch settings",
  user_preferences: "Preferences",
  setting_change_requests: "Change request",
  organizations: "Business",
  branches: "Branch",
  message_templates: "Message template",
  loyalty_rules: "Loyalty",
  crm_settings: "CRM",
  org_domains: "Domain",
  role_permissions: "Permissions",
  platform_settings: "Platform setting",
};

/** settings_change_history view first; fall back to audit_log pre-migration. */
export async function loadSettingsHistory(sb: any): Promise<any[]> {
  const view = await sb
    .from("settings_change_history")
    .select("id,org_id,user_id,setting_key,table_name,action,old_data,new_data,at")
    .order("at", { ascending: false })
    .limit(100);
  if (!view.error && Array.isArray(view.data)) {
    return view.data.map((row: any) => ({
      ...row,
      setting_key:
        row.setting_key ?? row.new_data?.key ?? row.old_data?.key ?? null,
    }));
  }
  const fallback = await sb
    .from("audit_log")
    .select("id,org_id,user_id,table_name,action,old_data,new_data,at")
    .in("table_name", SETTINGS_TABLES)
    .order("at", { ascending: false })
    .limit(100);
  return Array.isArray(fallback.data) ? fallback.data : [];
}

export async function loadPendingRequests(sb: any): Promise<any[]> {
  const { data, error } = await sb
    .from("setting_change_requests")
    .select(
      "id,org_id,key,proposed_value,requested_by,approved_by,status,reason,effective_at,created_at,decided_at",
    )
    .in("status", ["pending", "approved"])
    .order("created_at", { ascending: false })
    .limit(50);
  return error || !Array.isArray(data) ? [] : data;
}

function asObject(value: unknown): Record<string, any> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : null;
}

function changedKeys(oldData: Record<string, any> | null, newData: Record<string, any> | null): string {
  const keys = [...new Set([...Object.keys(oldData ?? {}), ...Object.keys(newData ?? {})])]
    .filter((key) => !["org_id", "updated_at", "updated_by", "key", "id", "value", "proposed_value"].includes(key))
    .filter((key) => JSON.stringify(oldData?.[key]) !== JSON.stringify(newData?.[key]));
  return keys.slice(0, 6).join(", ");
}

function displayValue(
  key: string | null,
  data: Record<string, any> | null,
  definition: SettingDefinition | null,
): unknown {
  if (!data || !("value" in data)) return null;
  if (!key) return "[redacted]";
  return redactSettingValue(key, data.value, definition);
}

function validTime(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

export function mapHistoryRows(
  rows: any[],
  definitions: readonly SettingDefinition[],
  actorNames: Record<string, string>,
): SettingHistoryRow[] {
  const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
  return rows.map((row) => {
    const oldData = asObject(row.old_data);
    const newData = asObject(row.new_data);
    const rawKey = row.setting_key ?? oldData?.key ?? newData?.key ?? null;
    const key = rawKey ? canonicalSettingKey(String(rawKey)) : null;
    const definition = key ? byKey.get(key) ?? null : null;
    const secret = Boolean(key && isSecretSettingKey(key, definition));
    const reasonText = newData?.reason ?? oldData?.reason ?? null;
    const parsedReason = splitReason(reasonText);
    const actorId = row.user_id ? String(row.user_id) : null;
    const oldValue = secret
      ? "[redacted]"
      : (displayValue(key, oldData, definition) ?? changedKeys(oldData, newData)) || "—";
    const newValue = secret
      ? "[redacted]"
      : (displayValue(key, newData, definition) ?? changedKeys(oldData, newData)) || "—";
    return {
      id: String(row.id),
      at: validTime(row.at) ?? "",
      area: AREA_LABELS[String(row.table_name)] ?? String(row.table_name ?? "Other"),
      action: String(row.action ?? "").toLowerCase(),
      key: key ?? "",
      oldValue,
      newValue,
      actor: actorId ? actorNames[actorId] ?? `${actorId.slice(0, 8)}…` : "System",
      reason: parsedReason.reason,
      source: parsedReason.source,
      effectiveAt: validTime(newData?.effective_at ?? oldData?.effective_at),
      table: String(row.table_name ?? ""),
      canRollback: Boolean(
        key && !secret && row.table_name === "org_settings" && row.action !== "INSERT" &&
          oldData && oldData.value !== undefined && oldData.value !== null,
      ),
    };
  });
}

export function mapRequestRows(
  rows: any[],
  definitions: readonly SettingDefinition[],
  actorNames: Record<string, string>,
): SettingRequestRow[] {
  const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
  return rows.map((row) => {
    const key = canonicalSettingKey(String(row.key ?? ""));
    const definition = byKey.get(key) ?? null;
    const parsed = splitReason(row.reason);
    const requesterId = String(row.requested_by ?? "");
    return {
      id: String(row.id),
      key,
      label: definition?.label ?? key,
      proposedValue: redactSettingValue(key, row.proposed_value, definition),
      requestedBy: requesterId,
      actor: requesterId
        ? actorNames[requesterId] ?? `${requesterId.slice(0, 8)}…`
        : "Unknown",
      status: String(row.status ?? "pending"),
      reason: parsed.reason,
      source: parsed.source,
      effectiveAt: validTime(row.effective_at),
      createdAt: validTime(row.created_at) ?? "",
    };
  });
}
