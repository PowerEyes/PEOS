"use server";
import { revalidatePath, revalidateTag } from "next/cache";
import { dbError } from "@poweros/business-rules";
import {
  canWriteSetting as canWriteSettingLocal,
  canonicalSettingKey,
  validateSettingValue as validateSettingValueLocal,
  type SettingDefinition,
} from "@poweros/settings";
import { supabaseServer } from "@/lib/supabase/server";
import { normalizeMapEmbed } from "@/lib/branch-map";
import { assertSubscriptionWritable, subscriptionGate } from "@/lib/entitlements";
import {
  getSettingsSnapshot,
  isSecretSettingKey,
  loadSettingDefinition,
  redactSettingValue,
  settingStorageKeys,
} from "@/lib/settings-catalog";
import { z } from "zod";
import {
  splitReason,
  withSource,
  type SettingDiffRow,
  type SettingWriteResult,
  type SettingsActor,
} from "./settings/governance";

type R = { error?: string; ok?: string };
type Entry = [string, unknown];
type WriteOptions = {
  source?: string;
  reason?: string;
  effectiveAt?: string | null;
  /** Only used internally when an owner applies an approved request. */
  allowApprovalBypass?: boolean;
  actor?: SettingsActor;
};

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

// Owner/admin gate shared by every settings mutation (also used by /company/*).
export async function adminCtx(): Promise<
  R & {
    sb?: any;
    orgId?: string;
    userId?: string;
    role?: string;
    name?: string | null;
  }
> {
  const sb = supabaseServer();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return { error: "Not authenticated" };
  const { data: profile } = await sb
    .from("profiles")
    .select("role_key, org_id, full_name")
    .eq("id", user.id)
    .single();
  if (!["owner", "admin"].includes(profile?.role_key ?? ""))
    return { error: "Only owners and admins can change settings." };
  if (!profile?.org_id)
    return { error: "No organisation linked to your account." };
  return {
    sb,
    orgId: profile.org_id,
    userId: user.id,
    role: profile.role_key,
    name: profile.full_name ?? null,
  };
}

function actorOf(ctx: {
  orgId?: string;
  userId?: string;
  role?: string;
  name?: string | null;
}): SettingsActor | null {
  if (!ctx.orgId || !ctx.userId) return null;
  return {
    orgId: ctx.orgId,
    userId: ctx.userId,
    role: ctx.role ?? "staff",
    name: ctx.name ?? null,
  };
}

function outcome(result: SettingWriteResult, message: string): R {
  if (result.error) return { error: result.error };
  if (result.proposed?.length) {
    return {
      ok: `${message} ${result.proposed.length} change request${result.proposed.length === 1 ? "" : "s"} sent for owner approval.`,
    };
  }
  return { ok: message };
}

function isJsonValue(value: unknown): boolean {
  if (value === undefined) return false;
  try {
    JSON.stringify(value);
    return true;
  } catch {
    return false;
  }
}

/** Per-key authority: DB RPC first, code catalog as the pre-migration fallback. */
async function assertCanWrite(
  sb: any,
  canonical: string,
  definition: SettingDefinition | null,
  actor: SettingsActor,
): Promise<string | null> {
  if (!definition) {
    // Unknown keys fail open for module enforcement, but secret-looking keys
    // are still refused and the settings admin gate has already passed.
    return isSecretSettingKey(canonical, null)
      ? "Secret-looking settings cannot be changed through this form."
      : null;
  }
  if (definition.deprecated)
    return `${definition.label} is deprecated and cannot be changed.`;
  if (isSecretSettingKey(canonical, definition))
    return "Secret values cannot be changed here ΓÇö use the dedicated integration screen.";
  if (definition.writeRole === "owner" && actor.role !== "owner")
    return `Only the owner can change ${definition.label}.`;

  const localAllowed = canWriteSettingLocal(definition, actor.role, []);
  if (!localAllowed && !definition.writePermission)
    return `Your role cannot change ${definition.label}.`;

  let rpcAllowed: boolean | null = null;
  try {
    const { data, error } = await sb.rpc("can_write_setting", {
      p_key: canonical,
    });
    if (!error && typeof data === "boolean") rpcAllowed = data;
  } catch {
    // Control-plane migration not applied yet: the catalog check above stands.
  }
  if (rpcAllowed === false || (rpcAllowed === null && !localAllowed))
    return `Your role cannot change ${definition.label}.`;
  return null;
}

/** Per-key validation: SQL helper first, package validator as fallback. */
async function assertValidValue(
  sb: any,
  canonical: string,
  value: unknown,
  definition: SettingDefinition | null,
): Promise<string | null> {
  if (!isJsonValue(value)) return "That value cannot be saved.";
  if (!definition) {
    return value === null ? "A value is required." : null;
  }
  try {
    const { data, error } = await sb.rpc("validate_setting_value", {
      p_key: canonical,
      p_value: value,
    });
    if (!error && typeof data === "boolean")
      return data
        ? null
        : `Invalid value for ${definition.label}: check the expected type.`;
  } catch {
    // Fall through to the same rules in @poweros/settings.
  }
  const check = validateSettingValueLocal(definition, value);
  return check.ok
    ? null
    : `Invalid value for ${definition.label}: ${check.error ?? "validation failed"}.`;
}

function revalidateSetting(
  orgId: string,
  canonical: string,
  definition: SettingDefinition | null,
): void {
  revalidatePath("/settings");
  revalidateTag(`settings:${orgId}`);
  if (definition?.isPublic) {
    revalidateTag(`storefront:${orgId}`);
  }
  for (const path of definition?.revalidatePaths ?? []) {
    if (typeof path === "string" && /^\/[\w\-/[\].]*$/.test(path))
      revalidatePath(path);
  }
}

async function upsertChangeRequest(
  sb: any,
  orgId: string,
  canonical: string,
  value: unknown,
  actor: SettingsActor,
  options: WriteOptions,
): Promise<{ error?: string; id?: string }> {
  const reason = withSource(options.reason, options.source ?? "settings-ui");
  const payload = {
    org_id: orgId,
    key: canonical,
    proposed_value: value,
    requested_by: actor.userId,
    status: "pending",
    reason,
    effective_at: options.effectiveAt ?? null,
    decided_at: null,
    approved_by: null,
  };
  const { data: existing } = await sb
    .from("setting_change_requests")
    .select("id")
    .eq("org_id", orgId)
    .eq("key", canonical)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing?.id) {
    const { error } = await sb
      .from("setting_change_requests")
      .update({ ...payload, status: "pending" })
      .eq("id", existing.id);
    return error ? { error: dbError(error.message) } : { id: existing.id };
  }
  const { data: inserted, error } = await sb
    .from("setting_change_requests")
    .insert(payload)
    .select("id")
    .maybeSingle();
  return error
    ? { error: dbError(error.message) }
    : { id: (inserted as { id?: string } | null)?.id };
}

/**
 * One governed write path for every settings writer. Legacy org_settings keys
 * stay authoritative for SQL readers until place_sale/next_code are verified;
 * canonical keys are written alongside them for the catalog resolver.
 */
export async function putKeys(
  sb: any,
  orgId: string,
  entries: Entry[],
  options: WriteOptions = {},
): Promise<SettingWriteResult> {
  let actor = options.actor;
  if (!actor) {
    const ctx = await adminCtx();
    const derived = actorOf(ctx);
    if (ctx.error || !derived) return { error: ctx.error ?? "Not authenticated" };
    actor = derived;
  }

  const definitions = new Map<string, SettingDefinition | null>();
  const rows = new Map<string, { org_id: string; key: string; value: unknown }>();
  const seen = new Set<string>();
  const applied: string[] = [];
  const proposed: string[] = [];

  for (const [rawKey, value] of entries) {
    const canonical = canonicalSettingKey(String(rawKey));
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    let definition = definitions.get(canonical);
    if (definition === undefined) {
      definition = await loadSettingDefinition(sb, canonical);
      definitions.set(canonical, definition);
    }

    const denied = await assertCanWrite(sb, canonical, definition, actor);
    if (denied) return { error: denied, applied, proposed };
    const invalid = await assertValidValue(sb, canonical, value, definition);
    if (invalid) return { error: invalid, applied, proposed };

    if (definition?.requiresApproval && !options.allowApprovalBypass) {
      const request = await upsertChangeRequest(
        sb,
        orgId,
        canonical,
        value,
        actor,
        options,
      );
      if (request.error) return { error: request.error, applied, proposed };
      proposed.push(canonical);
      continue;
    }

    for (const storageKey of settingStorageKeys(canonical, definition)) {
      rows.set(storageKey, { org_id: orgId, key: storageKey, value });
    }
    applied.push(canonical);
  }

  const stored = [...rows.values()];
  if (stored.length) {
    const { error } = await sb
      .from("org_settings")
      .upsert(stored, { onConflict: "org_id,key" });
    if (error) return { error: dbError(error.message), applied, proposed };
  }
  for (const key of [...applied, ...proposed]) {
    revalidateSetting(orgId, key, definitions.get(key) ?? null);
  }
  return { applied, proposed };
}

async function governedWrite(
  entries: Entry[],
  options: WriteOptions = {},
): Promise<SettingWriteResult> {
  const a = await adminCtx();
  if (a.error || !a.sb || !a.orgId) return { error: a.error ?? "Not authenticated" };
  const actor = actorOf(a);
  if (!actor) return { error: "No organisation linked to your account." };
  return putKeys(a.sb, a.orgId, entries, { ...options, actor });
}

export async function saveSettings(
  data: Partial<{
    gst: boolean;
    gstin: string;
    maxDiscount: number;
    quoteDays: number;
    labDays: number;
    invoiceFooter: string;
    defaultSupplyType: "intrastate" | "interstate";
    defaultStateOfSupply: string;
  }>,
): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const entries: Entry[] = [];
  if (data.gst !== undefined) entries.push(["gst_enabled", !!data.gst]);
  if (data.gstin !== undefined) {
    const gstin = (data.gstin ?? "").trim().toUpperCase();
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin))
      return { error: "Enter a valid 15-character GSTIN." };
    entries.push(["gstin", gstin]);
  }
  if (data.maxDiscount !== undefined) {
    const value = Number(data.maxDiscount);
    entries.push([
      "max_staff_discount_pct",
      Math.min(100, Math.max(0, Number.isFinite(value) ? value : 10)),
    ]);
  }
  if (data.quoteDays !== undefined) {
    const value = Number(data.quoteDays);
    entries.push([
      "quotation_valid_days",
      Math.max(1, Number.isFinite(value) ? value : 14),
    ]);
  }
  if (data.labDays !== undefined)
    entries.push(["lab_lead_days", Math.max(1, Number(data.labDays) || 5)]);
  if (data.invoiceFooter !== undefined)
    entries.push(["invoice_footer", data.invoiceFooter.trim()]);
  if (data.defaultSupplyType !== undefined) {
    if (!["intrastate", "interstate"].includes(data.defaultSupplyType))
      return { error: "Choose a valid default supply type." };
    entries.push(["default_supply_type", data.defaultSupplyType]);
  }
  if (data.defaultStateOfSupply !== undefined) {
    const state = data.defaultStateOfSupply.trim();
    if (!state || state.length > 80)
      return { error: "Enter a valid state or union territory." };
    entries.push(["default_state_of_supply", state]);
  }
  if (!entries.length) return { error: "Nothing to save." };
  return outcome(
    await governedWrite(entries, { source: "settings-form" }),
    "Settings saved successfully.",
  );
}

export async function saveBusinessProfile(data: {
  legal_name: string;
  business_email: string;
  business_phone: string;
  billing_address: string;
  timezone: string;
  financial_year_start_month: number;
}): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  const p = z
    .object({
      legal_name: z.string().trim().max(160),
      business_email: z.union([
        z.literal(""),
        z.string().trim().email().max(254),
      ]),
      business_phone: z.string().trim().max(30),
      billing_address: z.string().trim().max(500),
      timezone: z.string().trim().min(1).max(64),
      financial_year_start_month: z.number().int().min(1).max(12),
    })
    .safeParse(data);
  if (!p.success)
    return { error: p.error.issues[0]?.message ?? "Invalid business profile." };
  try {
    new Intl.DateTimeFormat("en", { timeZone: p.data.timezone });
  } catch {
    return { error: "Enter a valid IANA timezone, such as Asia/Kolkata." };
  }
  const { error } = await a.sb
    .from("organizations")
    .update({ ...p.data, business_email: p.data.business_email || null })
    .eq("id", a.orgId);
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  revalidatePath("/print");
  revalidatePath("/finance");
  return { ok: "Business profile saved." };
}

export async function saveOrgName(name: string): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  const clean = (name ?? "").trim();
  if (!clean) return { error: "Organisation name cannot be empty." };
  const { error } = await a.sb
    .from("organizations")
    .update({ name: clean })
    .eq("id", a.orgId);
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  return { ok: "Business name updated." };
}

export async function saveBranch(data: {
  id: string;
  name: string;
  address: string;
  phone: string;
  email?: string | null;
  udyam_no?: string | null;
  image_path?: string | null;
  image_alt?: string | null;
  map?: string;
  legal_name?: string | null;
  gstin?: string | null;
  timezone?: string;
  opening_hours?: Record<
    string,
    { open: string; close: string; closed: boolean }
  >;
  invoice_terms?: string | null;
}): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  // Normalise + validate whatever was pasted (embed HTML / Maps link / address)
  // down to a safe https://*.google.com/mapsΓÇª URL ΓÇö raw HTML is never stored.
  const map = normalizeMapEmbed(data.map ?? "");
  if (map.error) return { error: map.error };
  const gstin = (data.gstin ?? "").trim().toUpperCase();
  if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin))
    return { error: "Enter a valid 15-character branch GSTIN." };
  const hoursSchema = z.record(
    z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
    z.object({
      open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      closed: z.boolean(),
    }),
  );
  const hours = hoursSchema.safeParse(data.opening_hours ?? {});
  if (!hours.success)
    return { error: "Enter valid opening and closing times for each weekday." };
  const timezone = (data.timezone ?? "Asia/Kolkata").trim();
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    return { error: "Enter a valid IANA branch timezone." };
  }
  const { error } = await a.sb
    .from("branches")
    .update({
      name: data.name.trim(),
      address: data.address.trim(),
      phone: data.phone.trim(),
      email: data.email?.trim() || null,
      udyam_no: data.udyam_no?.trim() || null,
      image_path: data.image_path?.trim() || null,
      image_alt: data.image_alt?.trim() || null,
      legal_name: data.legal_name?.trim() || null,
      gstin: gstin || null,
      timezone,
      opening_hours: hours.data,
      invoice_terms: data.invoice_terms?.trim() || null,
      map_embed: map.url || null,
    })
    .eq("id", data.id);
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  return { ok: "Branch updated." };
}

export async function addBranch(data: {
  code: string;
  name: string;
  address: string;
  phone: string;
  email?: string;
  udyam_no?: string;
  image_path?: string | null;
  image_alt?: string | null;
  map?: string;
  legal_name?: string | null;
  gstin?: string | null;
  timezone?: string;
  opening_hours?: Record<
    string,
    { open: string; close: string; closed: boolean }
  >;
  invoice_terms?: string | null;
}): Promise<R> {
  const blocked = await assertSubscriptionWritable();
  if (blocked) return { error: blocked };
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  if (!data.name.trim()) return { error: "Branch name is required." };
  const code = data.code.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{2,12}$/.test(code))
    return {
      error:
        "Branch code must be 2ΓÇô12 letters, numbers, dashes or underscores.",
    };
  const map = normalizeMapEmbed(data.map ?? "");
  if (map.error) return { error: map.error };
  const gstin = (data.gstin ?? "").trim().toUpperCase();
  if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin))
    return { error: "Enter a valid 15-character branch GSTIN." };
  const hoursSchema = z.record(
    z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
    z.object({
      open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      closed: z.boolean(),
    }),
  );
  const hours = hoursSchema.safeParse(data.opening_hours ?? {});
  if (!hours.success)
    return { error: "Enter valid opening and closing times for each weekday." };
  const timezone = (data.timezone ?? "Asia/Kolkata").trim();
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    return { error: "Enter a valid IANA branch timezone." };
  }
  const { data: inserted, error } = await a.sb
    .from("branches")
    .insert({
      org_id: a.orgId,
      code,
      name: data.name.trim(),
      address: data.address.trim(),
      phone: data.phone.trim(),
      email: data.email?.trim() || null,
      udyam_no: data.udyam_no?.trim() || null,
      image_path: data.image_path?.trim() || null,
      image_alt: data.image_alt?.trim() || null,
      legal_name: data.legal_name?.trim() || null,
      gstin: gstin || null,
      timezone,
      opening_hours: hours.data,
      invoice_terms: data.invoice_terms?.trim() || null,
      map_embed: map.url || null,
    })
    .select("id")
    .single();
  if (error) return { error: dbError(error.message) };
  const { data: hasDefault } = await a.sb
    .from("branches")
    .select("id")
    .eq("is_default_pickup", true)
    .maybeSingle();
  if (!hasDefault && inserted?.id) {
    const { error: e } = await a.sb.rpc("set_default_pickup_branch", {
      p_branch: inserted.id,
    });
    if (e) return { error: dbError(e.message) };
  }
  revalidatePath("/settings");
  return { ok: "Branch added." };
}

export async function setDefaultPickupBranch(id: string): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  const { error } = await a.sb.rpc("set_default_pickup_branch", {
    p_branch: id,
  });
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  revalidatePath("/api/store-branches");
  return { ok: "Default pickup branch updated." };
}
export async function setBranchActive(id: string, active: boolean): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  const { error } = await a.sb.rpc("set_branch_active", {
    p_branch: id,
    p_active: active,
  });
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  revalidatePath("/api/store-branches");
  return {
    ok: active
      ? "Branch reactivated."
      : "Branch deactivated. Existing records are retained.",
  };
}

export async function saveLoyalty(data: {
  earnRate: number;
  redeemRate: number;
  minRedeem: number;
  maxRedeemPct: number;
}): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  const row = {
    org_id: a.orgId,
    earn_rate: Math.max(0, Number(data.earnRate) || 0),
    redeem_rate: Math.max(1, Number(data.redeemRate) || 100),
    min_redeem: Math.max(0, Number(data.minRedeem) || 0),
    max_redeem_pct: Math.min(100, Math.max(0, Number(data.maxRedeemPct) || 0)),
  };
  const { data: existing } = await a.sb
    .from("loyalty_rules")
    .select("id")
    .eq("org_id", a.orgId)
    .maybeSingle();
  const { error } = existing
    ? await a.sb.from("loyalty_rules").update(row).eq("id", existing.id)
    : await a.sb.from("loyalty_rules").insert(row);
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  return { ok: "Loyalty rules saved." };
}

export async function saveWebsiteContact(data: {
  whatsappNumber: string;
  instagram: string;
}): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const wa = (data.whatsappNumber ?? "").replace(/\D/g, "");
  if (wa && wa.length < 10)
    return {
      error:
        "Enter a valid WhatsApp number (with country code, e.g. 919840496404).",
    };
  return outcome(
    await governedWrite(
      [
        ["whatsapp_number", wa],
        ["instagram", (data.instagram ?? "").trim()],
      ],
      { source: "settings-website" },
    ),
    "Website contact details saved.",
  );
}

export async function saveAnalytics(analyticsId: string): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  return outcome(
    await governedWrite(
      [["analytics_id", (analyticsId ?? "").trim()]],
      { source: "settings-integrations" },
    ),
    "Analytics ID saved.",
  );
}

export async function saveTemplate(data: {
  id: string;
  name: string;
  bodyAuto: string;
  bodyStaff: string;
  isActive: boolean;
  metaTemplate?: string;
}): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  if (!data.bodyStaff.trim() || !data.bodyAuto.trim())
    return { error: "Both message versions need a body." };
  const { data: template } = await a.sb
    .from("message_templates")
    .select("variables")
    .eq("id", data.id)
    .maybeSingle();
  const known = new Set<string>(template?.variables ?? []);
  for (const body of [data.bodyAuto, data.bodyStaff])
    for (const [, token] of body.matchAll(/\[([^\]]+)\]/g))
      if (!known.has(token.trim()))
        return {
          error: `Unknown message token [${token}]. Use only the template's existing variables.`,
        };
  const { error } = await a.sb
    .from("message_templates")
    .update({
      name: data.name.trim() || "Untitled template",
      body_auto: data.bodyAuto,
      body_staff: data.bodyStaff,
      is_active: !!data.isActive,
      // Approved Meta API template name ΓÇö read by the CRM edge functions on send
      meta_template: data.metaTemplate?.trim() || "",
      updated_at: new Date().toISOString(),
    })
    .eq("id", data.id);
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  return { ok: "Template saved." };
}

export async function createTemplate(data: {
  name: string;
  category: string;
  bodyAuto: string;
  bodyStaff: string;
  variables: string;
  metaTemplate?: string;
}): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  const p = z
    .object({
      name: z.string().trim().min(2).max(100),
      category: z.enum([
        "onboarding",
        "order",
        "repair",
        "after_sales",
        "feedback",
        "relationship",
        "staff",
        "documents",
        "appointments",
        "sales",
        "finance",
        "automation",
        "general",
      ]),
      bodyAuto: z.string().trim().min(1).max(4000),
      bodyStaff: z.string().trim().min(1).max(8000),
      variables: z.string().max(1000),
      metaTemplate: z.string().trim().max(120).optional(),
    })
    .safeParse(data);
  if (!p.success)
    return { error: p.error.issues[0]?.message ?? "Invalid message template." };
  const variables = [
    ...new Set(
      p.data.variables
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
  if (variables.some((x) => x.length > 50 || !/^[\w -]+$/.test(x)))
    return {
      error:
        "Variable names can use letters, numbers, spaces, underscores and hyphens.",
    };
  for (const body of [p.data.bodyAuto, p.data.bodyStaff])
    for (const [, token] of body.matchAll(/\[([^\]]+)\]/g))
      if (!variables.includes(token.trim()))
        return {
          error: `Declare [${token}] in the variables list before saving.`,
        };
  const slug =
    p.data.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 48) || "template";
  const { data: existing } = await a.sb
    .from("message_templates")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await a.sb
    .from("message_templates")
    .insert({
      org_id: a.orgId,
      key: `${slug}_${crypto.randomUUID().slice(0, 8)}`,
      category: p.data.category,
      name: p.data.name,
      body_auto: p.data.bodyAuto,
      body_staff: p.data.bodyStaff,
      meta_template: p.data.metaTemplate?.trim() ?? "",
      variables,
      sort_order: (existing?.sort_order ?? 0) + 1,
      is_active: true,
    });
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  return { ok: "Message template created." };
}
export async function archiveTemplate(
  id: string,
  archived: boolean,
): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb) return { error: a.error };
  const { error } = await a.sb
    .from("message_templates")
    .update({ is_active: !archived, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  return {
    ok: archived
      ? "Template archived and removed from active message choices."
      : "Template restored.",
  };
}

export async function savePrefixes(
  prefixes: Record<string, string>,
): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(prefixes ?? {})) {
    const key = k.trim();
    const val = (v ?? "").trim();
    if (key) clean[key] = val;
  }
  return outcome(
    await governedWrite([["code_prefixes", clean]], {
      source: "settings-prefixes",
    }),
    "Code prefixes saved. New codes use them immediately.",
  );
}

// ΓöÇΓöÇ Settings governance: proposals, decisions, import/export, rollback ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

export async function proposeSettingChange(
  key: string,
  value: unknown,
  reason?: string,
  effectiveAt?: string | null,
): Promise<R & { id?: string }> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb || !a.orgId) return { error: a.error ?? "Not authenticated" };
  const actor = actorOf(a);
  if (!actor) return { error: "No organisation linked to your account." };
  const canonical = canonicalSettingKey(String(key ?? ""));
  if (!canonical) return { error: "Choose a setting." };
  const definition = await loadSettingDefinition(a.sb, canonical);
  if (!definition) return { error: "Unknown setting key." };
  const denied = await assertCanWrite(a.sb, canonical, definition, actor);
  if (denied) return { error: denied };
  const invalid = await assertValidValue(a.sb, canonical, value, definition);
  if (invalid) return { error: invalid };
  const request = await upsertChangeRequest(
    a.sb,
    a.orgId,
    canonical,
    value,
    actor,
    { reason, effectiveAt, source: "proposal-form" },
  );
  if (request.error) return { error: request.error };
  revalidatePath("/settings");
  revalidateTag(`settings:${a.orgId}`);
  return { ok: "Change request submitted for approval.", id: request.id };
}

async function loadChangeRequest(sb: any, orgId: string, id: string): Promise<any | null> {
  const { data } = await sb
    .from("setting_change_requests")
    .select(
      "id,org_id,key,proposed_value,requested_by,approved_by,status,reason,effective_at,created_at,decided_at",
    )
    .eq("id", id)
    .eq("org_id", orgId)
    .maybeSingle();
  return data ?? null;
}

export async function approveSettingChange(
  id: string,
  reason?: string,
): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb || !a.orgId) return { error: a.error ?? "Not authenticated" };
  const actor = actorOf(a);
  if (!actor) return { error: "No organisation linked to your account." };
  const request = await loadChangeRequest(a.sb, a.orgId, String(id ?? ""));
  if (!request) return { error: "Change request not found." };
  if (!["pending", "approved"].includes(request.status))
    return { error: "That request has already been decided." };

  const canonical = canonicalSettingKey(String(request.key));
  const definition = await loadSettingDefinition(a.sb, canonical);
  const denied = await assertCanWrite(a.sb, canonical, definition, actor);
  if (denied) return { error: denied };
  const invalid = await assertValidValue(
    a.sb,
    canonical,
    request.proposed_value,
    definition,
  );
  if (invalid) return { error: invalid };

  const decidedAt = new Date().toISOString();
  const effectiveAt =
    typeof request.effective_at === "string" ? request.effective_at : null;
  // effective_at is recorded on the decision; the approval itself applies the
  // value now so a request can never get stuck in a scheduled state.
  const written = await putKeys(
    a.sb,
    a.orgId,
    [[canonical, request.proposed_value]],
    {
      actor,
      allowApprovalBypass: true,
      source: `approval:${request.id}`,
      reason: reason ?? splitReason(request.reason).reason ?? undefined,
    },
  );
  if (written.error) return { error: written.error };
  const { error } = await a.sb
    .from("setting_change_requests")
    .update({
      status: "applied",
      approved_by: actor.userId,
      decided_at: decidedAt,
      effective_at: effectiveAt ?? decidedAt,
    })
    .eq("id", request.id);
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  revalidateTag(`settings:${a.orgId}`);
  return {
    ok: `Approved and applied ${canonical}. Previous value is available in the rollback history.`,
  };
}

export async function rejectSettingChange(
  id: string,
  reason?: string,
): Promise<R> {
  const a = await adminCtx();
  if (a.error || !a.sb || !a.orgId) return { error: a.error ?? "Not authenticated" };
  const actor = actorOf(a);
  if (!actor) return { error: "No organisation linked to your account." };
  const request = await loadChangeRequest(a.sb, a.orgId, String(id ?? ""));
  if (!request) return { error: "Change request not found." };
  if (!["pending", "approved"].includes(request.status))
    return { error: "That request has already been decided." };
  const canonical = canonicalSettingKey(String(request.key));
  const definition = await loadSettingDefinition(a.sb, canonical);
  if (definition?.writeRole === "owner" && actor.role !== "owner")
    return { error: "Only the owner can decide this request." };
  const original = splitReason(request.reason);
  const note = (reason ?? "").trim().slice(0, 600);
  const storedReason = withSource(
    [original.reason, note ? `Rejected: ${note}` : null].filter(Boolean).join(" ┬╖ "),
    "reject",
  );
  const { error } = await a.sb
    .from("setting_change_requests")
    .update({
      status: "rejected",
      approved_by: actor.userId,
      decided_at: new Date().toISOString(),
      reason: storedReason,
    })
    .eq("id", request.id);
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  revalidateTag(`settings:${a.orgId}`);
  return { ok: "Change request rejected." };
}

type ExportResult = {
  error?: string;
  ok?: string;
  values?: Record<string, unknown>;
  redacted?: string[];
  exportedAt?: string;
};

export async function exportSettings(): Promise<ExportResult> {
  const a = await adminCtx();
  if (a.error || !a.sb || !a.orgId) return { error: a.error ?? "Not authenticated" };
  const snapshot = await getSettingsSnapshot({
    client: a.sb,
    context: { orgId: a.orgId },
  });
  const values: Record<string, unknown> = {};
  const redacted: string[] = [];
  for (const definition of snapshot.definitions) {
    if (isSecretSettingKey(definition.key, definition)) {
      redacted.push(definition.key);
      continue;
    }
    const value = snapshot.values[definition.key];
    if (value !== undefined)
      values[definition.key] = redactSettingValue(definition.key, value, definition);
  }
  return {
    ok: "Export ready. Secret settings are excluded.",
    values,
    redacted,
    exportedAt: new Date().toISOString(),
  };
}

function parseImportValues(input: unknown): Record<string, unknown> | null {
  let source = input;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      return null;
    }
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const candidate = source as Record<string, unknown>;
  const nested = candidate.values;
  if (nested && typeof nested === "object" && !Array.isArray(nested))
    return nested as Record<string, unknown>;
  return candidate;
}

async function buildSettingDiff(
  sb: any,
  orgId: string,
  input: unknown,
): Promise<{ error?: string; diff: SettingDiffRow[]; clean: Entry[] }> {
  const values = parseImportValues(input);
  if (!values) return { error: "Paste a JSON object of setting values.", diff: [], clean: [] };
  const snapshot = await getSettingsSnapshot({
    client: sb,
    context: { orgId },
  });
  const labels = new Map(snapshot.definitions.map((d) => [d.key, d.label]));
  const diff: SettingDiffRow[] = [];
  const clean: Entry[] = [];
  for (const [rawKey, value] of Object.entries(values)) {
    const canonical = canonicalSettingKey(rawKey);
    const definition = await loadSettingDefinition(sb, canonical);
    const label = definition?.label ?? labels.get(canonical) ?? canonical;
    if (isSecretSettingKey(canonical, definition)) {
      diff.push({
        key: canonical,
        label,
        status: "secret",
        oldValue: "[redacted]",
        newValue: "[redacted]",
        message: "Secret settings are never imported or exported.",
      });
      continue;
    }
    const invalid = await assertValidValue(sb, canonical, value, definition);
    if (invalid) {
      diff.push({
        key: canonical,
        label,
        status: "invalid",
        oldValue: redactSettingValue(
          canonical,
          snapshot.values[canonical] ?? snapshot.rawValues[canonical],
          definition,
        ),
        newValue: redactSettingValue(canonical, value, definition),
        message: invalid,
      });
      continue;
    }
    const oldValue = redactSettingValue(
      canonical,
      snapshot.values[canonical] ?? snapshot.rawValues[canonical],
      definition,
    );
    const newValue = redactSettingValue(canonical, value, definition);
    const status: SettingDiffRow["status"] =
      JSON.stringify(oldValue) === JSON.stringify(newValue)
        ? "unchanged"
        : definition
          ? oldValue === undefined
            ? "added"
            : "changed"
          : "unknown";
    diff.push({ key: canonical, label, status, oldValue, newValue });
    if (status !== "unchanged") clean.push([canonical, value]);
  }
  return { diff, clean };
}

export async function diffSettings(input: {
  values: Record<string, unknown> | string;
}): Promise<{ error?: string; diff: SettingDiffRow[] }> {
  const a = await adminCtx();
  if (a.error || !a.sb || !a.orgId) return { error: a.error ?? "Not authenticated", diff: [] };
  const result = await buildSettingDiff(a.sb, a.orgId, input?.values);
  return { error: result.error, diff: result.diff };
}

export async function importSettings(input: {
  values: Record<string, unknown> | string;
  dryRun?: boolean;
  reason?: string;
}): Promise<R & { diff: SettingDiffRow[] }> {
  const a = await adminCtx();
  if (a.error || !a.sb || !a.orgId)
    return { error: a.error ?? "Not authenticated", diff: [] };
  const actor = actorOf(a);
  if (!actor) return { error: "No organisation linked to your account.", diff: [] };
  const result = await buildSettingDiff(a.sb, a.orgId, input?.values);
  if (result.error) return { error: result.error, diff: result.diff };
  if (input?.dryRun || !result.clean.length) {
    return {
      ok: input?.dryRun
        ? "Preview only ΓÇö nothing was applied."
        : "No changes to apply.",
      diff: result.diff,
    };
  }
  const gate = await subscriptionGate(); if (gate) return { ...gate, diff: result.diff };
  const written = await putKeys(a.sb, a.orgId, result.clean, {
    actor,
    source: "settings-import",
    reason: input?.reason,
  });
  return { ...outcome(written, "Import applied."), diff: result.diff };
}

async function loadHistoryRow(sb: any, orgId: string, id: string): Promise<any | null> {
  const columns =
    "id,org_id,user_id,setting_key,table_name,action,old_data,new_data,at";
  const view = await sb
    .from("settings_change_history")
    .select(columns)
    .eq("id", id)
    .maybeSingle();
  if (!view.error && view.data?.org_id === orgId) return view.data;
  const fallback = await sb
    .from("audit_log")
    .select(columns.replace("setting_key,", ""))
    .eq("id", id)
    .maybeSingle();
  return fallback.data?.org_id === orgId ? fallback.data : null;
}

export async function rollbackSettingChange(
  input: string | { id: string },
): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await adminCtx();
  if (a.error || !a.sb || !a.orgId) return { error: a.error ?? "Not authenticated" };
  const actor = actorOf(a);
  if (!actor) return { error: "No organisation linked to your account." };
  const id = typeof input === "string" ? input : input?.id;
  if (!id) return { error: "Choose a history entry." };
  const row = await loadHistoryRow(a.sb, a.orgId, String(id));
  if (!row) return { error: "History entry not found." };

  // Only org_settings UPDATE/DELETE rows carry a directly restorable value.
  if (row.table_name !== "org_settings" || row.action === "INSERT")
    return { error: "This change cannot be rolled back automatically." };
  const data = row.old_data && typeof row.old_data === "object" ? row.old_data : null;
  const rawKey = data?.key ?? row.setting_key;
  if (!rawKey || data?.value === undefined || data?.value === null)
    return { error: "No previous value is recorded for this change." };
  const canonical = canonicalSettingKey(String(rawKey));
  const definition = await loadSettingDefinition(a.sb, canonical);
  if (isSecretSettingKey(canonical, definition))
    return { error: "Secret values cannot be rolled back through this form." };

  const written = await putKeys(a.sb, a.orgId, [[canonical, data.value]], {
    actor,
    source: `rollback:${String(id)}`,
    reason: "Restored previous value from change history",
  });
  return outcome(written, "Previous value restored.");
}
