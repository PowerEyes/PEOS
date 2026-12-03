"use server";
// Platform server actions — every one gated by the platform authorization scope.
// Service-role client is only obtained AFTER requirePlatform() succeeds.
import { revalidatePath } from "next/cache";
import { createRazorpayRefund } from "@/lib/razorpay";
import { requirePlatform, type PlatformUser, type PlatformRole } from "@/lib/platform-guard";
import { supabaseAdmin } from "@/lib/supabase/admin";

type R = { error?: string; ok?: string };

async function platformCtx(roles: PlatformRole[] = ["super_admin", "support", "billing"]): Promise<R & { pu?: PlatformUser; admin?: any }> {
  const pu = await requirePlatform();
  if (!roles.includes(pu.platform_role)) return { error: "Your platform role cannot perform this action." };
  return { pu, admin: supabaseAdmin() };
}

async function audit(admin: any, pu: PlatformUser, action: string, targetType?: string, targetId?: string, metadata: any = {}) {
  await admin.from("platform_audit_logs").insert({ actor_id: pu.user_id, action, target_type: targetType, target_id: targetId ?? null, metadata });
}

export async function setPlanActive(id: string, active: boolean): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  const { error } = await a.admin.from("billing_plans").update({ active }).eq("id", id);
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "plan.set_active", "billing_plan", id, { active });
  revalidatePath("/platform/plans");
  return { ok: active ? "Plan activated." : "Plan deactivated." };
}

export async function savePlan(data: {
  id?: string; code: string; name: string; price_minor: number | null; interval: "month" | "year";
  trial_days: number; grace_days: number; max_branches: number | null; max_employees: number | null;
  max_customers: number | null; storage_mb: number | null; features: Record<string, unknown>;
}): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  if (!/^[a-z0-9_-]{2,32}$/.test(data.code)) return { error: "Plan code must be 2–32 lowercase letters, numbers, dashes or underscores." };
  if (!data.name.trim()) return { error: "Plan name is required." };
  if (data.price_minor != null && data.price_minor < 0) return { error: "Price cannot be negative." };
  const row = {
    code: data.code, name: data.name.trim(), price_minor: data.price_minor, interval: data.interval,
    trial_days: Math.max(0, data.trial_days | 0), grace_days: Math.max(0, data.grace_days | 0),
    max_branches: data.max_branches, max_employees: data.max_employees,
    max_customers: data.max_customers, storage_mb: data.storage_mb,
    features: data.features ?? {},
  };
  let err;
  if (data.id) ({ error: err } = await a.admin.from("billing_plans").update(row).eq("id", data.id));
  else ({ error: err } = await a.admin.from("billing_plans").insert(row));
  if (err) return { error: err.message };
  await audit(a.admin, a.pu!, data.id ? "plan.update" : "plan.create", "billing_plan", data.id, { code: data.code });
  revalidatePath("/platform/plans");
  return { ok: data.id ? "Plan updated." : "Plan created." };
}

export async function suspendCompany(orgId: string, suspended: boolean): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  const status = suspended ? "suspended" : "active";
  const { error } = await a.admin.from("org_subscriptions").update({ status }).eq("org_id", orgId);
  if (error) return { error: error.message };
  await a.admin.from("subscription_events").insert({ org_id: orgId, event_type: suspended ? "company.suspended" : "company.reactivated", actor_id: a.pu!.user_id });
  await audit(a.admin, a.pu!, suspended ? "company.suspend" : "company.reactivate", "organization", orgId, { status });
  revalidatePath("/platform/companies");
  return { ok: suspended ? "Company suspended." : "Company reactivated." };
}

export async function changeSubscriptionPlan(orgId: string, planId: string): Promise<R> {
  const a = await platformCtx(["super_admin", "billing"]);
  if (a.error || !a.admin) return { error: a.error };
  const { data: plan } = await a.admin.from("billing_plans").select("id").eq("id", planId).maybeSingle();
  if (!plan) return { error: "Plan not found." };
  const { data: existing } = await a.admin.from("org_subscriptions").select("id").eq("org_id", orgId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  let err;
  if (existing) ({ error: err } = await a.admin.from("org_subscriptions").update({ plan_id: planId, status: "active", current_period_start: new Date().toISOString() }).eq("id", existing.id));
  else ({ error: err } = await a.admin.from("org_subscriptions").insert({ org_id: orgId, plan_id: planId, status: "active", current_period_start: new Date().toISOString() }));
  if (err) return { error: err.message };
  await a.admin.from("subscription_events").insert({ org_id: orgId, event_type: "subscription.plan_changed", actor_id: a.pu!.user_id, payload: { plan_id: planId } });
  await audit(a.admin, a.pu!, "subscription.change_plan", "organization", orgId, { plan_id: planId });
  revalidatePath("/platform/companies");
  return { ok: "Subscription plan changed." };
}

export async function registerCompanyManual(data: { name: string; ownerEmail: string; planCode: string }): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  if (!data.name.trim()) return { error: "Company name is required." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.ownerEmail)) return { error: "Enter a valid owner email." };
  // Resolve the plan BEFORE creating the company: an org without a subscription
  // row sits in status 'none' (writes blocked) until the grandfather backfill
  // would adopt it — a new registration must never fall into that hole.
  const { data: plan } = await a.admin.from("billing_plans").select("id, trial_days").eq("code", data.planCode).maybeSingle();
  if (!plan) return { error: "Plan not found — pick an existing plan code." };
  const { data: org, error } = await a.admin.from("organizations").insert({ name: data.name.trim() }).select("id").single();
  if (error) return { error: error.message };
  const now = new Date();
  const { error: subErr } = await a.admin.from("org_subscriptions").insert({
    org_id: org.id, plan_id: plan.id, status: "trialing",
    trial_ends_at: new Date(now.getTime() + (plan.trial_days ?? 14) * 86400000).toISOString(),
    current_period_start: now.toISOString(),
  });
  if (subErr) return { error: subErr.message };
  await audit(a.admin, a.pu!, "company.register", "organization", org.id, { name: data.name, owner_email: data.ownerEmail, plan: data.planCode });
  revalidatePath("/platform/companies");
  return { ok: "Company registered. The owner will receive an invitation to set up their account." };
}

export async function addPlatformUser(data: { email: string; platform_role: PlatformRole }): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) return { error: "Enter a valid email." };
  const { error } = await a.admin.from("platform_users").insert({ email: data.email.trim().toLowerCase(), platform_role: data.platform_role });
  if (error) return { error: error.message.includes("duplicate") ? "That email already has platform access." : error.message };
  await audit(a.admin, a.pu!, "platform_user.add", "platform_user", undefined, { email: data.email, role: data.platform_role });
  revalidatePath("/platform/admin");
  return { ok: "Platform user added." };
}

export async function setPlatformUserRole(id: string, role: PlatformRole): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  const { error } = await a.admin.from("platform_users").update({ platform_role: role }).eq("id", id);
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "platform_user.role", "platform_user", id, { role });
  revalidatePath("/platform/admin");
  return { ok: "Role updated." };
}

export async function setPlatformUserActive(id: string, active: boolean): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  const { error } = await a.admin.from("platform_users").update({ is_active: active }).eq("id", id);
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, active ? "platform_user.enable" : "platform_user.disable", "platform_user", id, { active });
  revalidatePath("/platform/admin");
  return { ok: active ? "Enabled." : "Disabled." };
}

export async function setEntitlementEnforcement(mode: "log" | "enforce"): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  if (mode !== "log" && mode !== "enforce") return { error: "Unknown enforcement mode." };
  const { error } = await a.admin.from("platform_settings").upsert(
    { key: "entitlement_enforcement", value: mode, updated_at: new Date().toISOString(), updated_by: a.pu!.user_id },
    { onConflict: "key" },
  );
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "entitlement.set_enforcement", "platform_setting", "entitlement_enforcement", { mode });
  revalidatePath("/platform/security");
  return {
    ok: mode === "enforce"
      ? "Enforcement is ON: blocked writes are now refused."
      : "Enforcement is log-only: blocked writes are recorded and allowed.",
  };
}

export async function setMaintenanceMode(data: { enabled: boolean; message: string }): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  const message = data.message.trim();
  if (data.enabled && !message) return { error: "A maintenance message is required when maintenance mode is on." };
  if (message.length > 500) return { error: "Message must be 500 characters or fewer." };
  const { error } = await a.admin.from("platform_settings").upsert(
    { key: "maintenance_mode", value: { enabled: data.enabled, message }, updated_at: new Date().toISOString(), updated_by: a.pu!.user_id },
    { onConflict: "key" },
  );
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "maintenance.set", "platform_setting", "maintenance_mode", { enabled: data.enabled });
  revalidatePath("/platform/maintenance");
  return { ok: data.enabled ? "Maintenance mode enabled." : "Maintenance mode disabled." };
}

export async function publishAnnouncement(data: { title: string; body: string; target: "all" | "trialing" | "past_due" | "expired" }): Promise<R> {
  const a = await platformCtx(["super_admin", "support"]);
  if (a.error || !a.admin) return { error: a.error };
  if (!data.title.trim() || !data.body.trim()) return { error: "Title and body are required." };
  const { error } = await a.admin.from("announcements").insert({ title: data.title.trim(), body: data.body.trim(), target: data.target, created_by: a.pu!.user_id });
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "announcement.publish", "announcement");
  revalidatePath("/platform/support");
  return { ok: "Announcement published." };
}

// ── Break-glass: explicit, audited access to a company's private records ─────
// plan §10: platform admins have no standing access to company data; a grant
// is per-user, per-company, reason-logged and expires after 30 minutes (the
// expiry default lives in the database, so a buggy caller cannot mint a
// longer-lived one). /platform/companies/[id]/records refuses to render the
// data without an active grant, and logs the view.

export async function grantBreakGlass(orgId: string, reason: string): Promise<R> {
  const a = await platformCtx(["super_admin", "support"]);
  if (a.error || !a.admin) return { error: a.error };
  const why = reason.trim();
  if (why.length < 10) return { error: "Give a reason of at least 10 characters — it is recorded in the platform audit log." };
  const { error } = await a.admin.from("break_glass_grants").insert({
    org_id: orgId, platform_user_id: a.pu!.user_id, reason: why,
  });
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "break_glass.granted", "organization", orgId, { reason: why });
  revalidatePath(`/platform/companies/${orgId}/records`);
  return { ok: "Break-glass access granted for 30 minutes. The grant and every view are recorded in the platform audit log." };
}

export async function revokeBreakGlass(grantId: string, orgId: string): Promise<R> {
  const a = await platformCtx(["super_admin", "support"]);
  if (a.error || !a.admin) return { error: a.error };
  const { error } = await a.admin.from("break_glass_grants")
    .update({ revoked_at: new Date().toISOString() }).eq("id", grantId).is("revoked_at", null);
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "break_glass.revoked", "organization", orgId, { grant_id: grantId });
  revalidatePath(`/platform/companies/${orgId}/records`);
  return { ok: "Access revoked." };
}

const LEAD_STATUSES = ["new", "contacted", "converted", "rejected"] as const;

export async function setLeadStatus(id: string, status: string, note: string): Promise<R> {
  const a = await platformCtx(["super_admin", "support"]);
  if (a.error || !a.admin) return { error: a.error };
  if (!LEAD_STATUSES.includes(status as (typeof LEAD_STATUSES)[number])) {
    return { error: "Unknown lead status." };
  }
  if (note.length > 500) return { error: "Internal note must be 500 characters or fewer." };

  const { error } = await a.admin
    .from("saas_leads")
    .update({ status, note: note.trim() || null, handled_by: a.pu!.user_id, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { error: error.message };

  await audit(a.admin, a.pu!, "lead.status_changed", "saas_lead", id, { status, note: note.trim() || null });
  revalidatePath("/platform/leads");
  return { ok: `Lead marked ${status}.` };
}

export async function setIpAllowlist(ips: string[]): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  const list = [...new Set(ips.map((x) => x.trim()).filter(Boolean))];
  if (list.some((x) => !/^[0-9a-fA-F:.]{3,45}$/.test(x))) return { error: "One of the entries is not a valid IP address." };
  const { clientIp } = await import("@/lib/platform-guard");
  if (list.length > 0 && !list.includes(clientIp())) return { error: `Your current IP (${clientIp()}) must be in the list, or you would lock yourself out.` };
  const { error } = await a.admin.from("platform_settings").upsert({ key: "platform_ip_allowlist", value: list, updated_at: new Date().toISOString(), updated_by: a.pu!.user_id }, { onConflict: "key" });
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "platform.set_ip_allowlist", "platform_setting", "platform_ip_allowlist", { count: list.length });
  revalidatePath("/platform/security");
  return { ok: list.length ? `Platform access is limited to ${list.length} IP address(es).` : "IP allowlist cleared — access is not restricted by IP." };
}

export async function resetStaffTwoFactor(userId: string): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  if (userId === a.pu!.user_id) return { error: "Use another super admin to reset your own two-step verification." };
  const { data, error } = await a.admin.auth.admin.mfa.listFactors({ userId });
  if (error) return { error: error.message };
  for (const f of data?.factors ?? []) await a.admin.auth.admin.mfa.deleteFactor({ id: f.id, userId });
  await audit(a.admin, a.pu!, "platform.reset_staff_2fa", "platform_user", userId, {});
  revalidatePath("/platform/admin");
  return { ok: "Two-step verification reset. They must enrol again at next sign-in." };
}


export async function createCoupon(d: { code: string; kind: "percent" | "amount"; value: number; maxRedemptions: number | null; planCodes: string[]; validUntil: string; description: string }): Promise<R> {
  const a = await platformCtx(["super_admin", "billing"]);
  if (a.error || !a.admin) return { error: a.error };
  const code = d.code.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) return { error: "Code must be 3–32 letters, digits, - or _." };
  if (!Number.isInteger(d.value) || d.value <= 0) return { error: "Enter a whole-number value above zero." };
  if (d.kind === "percent" && d.value > 99) return { error: "A percentage coupon must be 1–99." };
  const { error } = await a.admin.from("billing_coupons").insert({ code, kind: d.kind, value: d.kind === "amount" ? d.value * 100 : d.value, max_redemptions: d.maxRedemptions, plan_codes: d.planCodes.length ? d.planCodes : null, valid_until: d.validUntil ? new Date(d.validUntil + "T23:59:59+05:30").toISOString() : null, description: d.description || null, created_by: a.pu!.user_id });
  if (error) return { error: error.message.includes("duplicate") ? "That code already exists." : error.message };
  await audit(a.admin, a.pu!, "coupon.create", "coupon", code, { kind: d.kind, value: d.value });
  revalidatePath("/platform/coupons"); return { ok: "Coupon created." };
}
export async function setCouponActive(id: string, active: boolean): Promise<R> {
  const a = await platformCtx(["super_admin", "billing"]);
  if (a.error || !a.admin) return { error: a.error };
  const { error } = await a.admin.from("billing_coupons").update({ active }).eq("id", id);
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, active ? "coupon.activate" : "coupon.deactivate", "coupon", id, {});
  revalidatePath("/platform/coupons"); return { ok: active ? "Coupon activated." : "Coupon deactivated." };
}

/** Refund (money back through Razorpay) or credit note (record only) against a paid invoice. */
export async function issueCreditNote(invoiceId: string, kind: "refund" | "credit", amountRupees: number, reason: string): Promise<R> {
  const a = await platformCtx(["super_admin", "billing"]);
  if (a.error || !a.admin) return { error: a.error };
  const amountMinor = Math.round(amountRupees * 100);
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) return { error: "Enter an amount above zero." };
  if (!reason.trim()) return { error: "A reason is required." };
  const { data: inv } = await a.admin.from("subscription_invoices").select("id, org_id, amount_minor, status").eq("id", invoiceId).maybeSingle();
  if (!inv) return { error: "Invoice not found." };
  let paymentId: string | null = null, paymentRowId: string | null = null;
  if (kind === "refund") {
    const { data: pay } = await a.admin.from("subscription_payments").select("id, provider_payment_id").eq("invoice_id", invoiceId).eq("status", "succeeded").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!pay?.provider_payment_id) return { error: "No captured online payment found for this invoice. Issue a credit note instead." };
    paymentId = pay.provider_payment_id; paymentRowId = pay.id;
  }
  // The DB trigger blocks anything that would exceed the invoice total, before any money moves.
  const { data: note, error: eIns } = await a.admin.from("subscription_credit_notes").insert({ org_id: inv.org_id, invoice_id: invoiceId, kind, amount_minor: amountMinor, reason: reason.trim(), status: kind === "credit" ? "processed" : "requested", created_by: a.pu!.user_id }).select("id").single();
  if (eIns || !note) return { error: eIns?.message.replace(/^.*?(ERROR:\s*)/, "") ?? "Could not record the credit note." };
  if (kind === "refund") {
    try {
      const r = await createRazorpayRefund(paymentId!, amountMinor, { invoice_id: invoiceId, credit_note_id: note.id });
      await a.admin.from("subscription_credit_notes").update({ status: "processed", provider_refund_id: r.id }).eq("id", note.id);
    } catch (e: any) {
      await a.admin.from("subscription_credit_notes").update({ status: "failed", error: String(e?.message ?? e).slice(0, 300) }).eq("id", note.id);
      return { error: `Refund failed: ${e?.message ?? "unknown error"}. Nothing was refunded.` };
    }
  }
  const { data: sums } = await a.admin.from("subscription_credit_notes").select("amount_minor").eq("invoice_id", invoiceId).eq("status", "processed");
  const issued = (sums ?? []).reduce((t: number, r: any) => t + Number(r.amount_minor), 0);
  if (issued >= Number(inv.amount_minor)) {
    await a.admin.from("subscription_invoices").update({ status: "credited" }).eq("id", invoiceId);
    if (paymentRowId && kind === "refund") await a.admin.from("subscription_payments").update({ status: "refunded" }).eq("id", paymentRowId);
  }
  await audit(a.admin, a.pu!, `invoice.${kind}`, "subscription_invoice", invoiceId, { amount_minor: amountMinor });
  revalidatePath("/platform/billing");
  return { ok: kind === "refund" ? "Refund issued through Razorpay." : "Credit note recorded." };
}

// ───────── Per-tenant limits / feature overrides ─────────
export async function saveEntitlementOverride(orgId: string, data: { limits: Record<string, number | null>; features: Record<string, boolean>; note: string; expires_at: string | null }): Promise<R> {
  const a = await platformCtx(["super_admin", "billing"]);
  if (a.error || !a.admin) return { error: a.error };
  if (!data.note?.trim()) return { error: "A note explaining the override is required." };
  const row = { org_id: orgId, limits: data.limits, features: data.features, note: data.note.trim(), expires_at: data.expires_at, updated_by: a.pu!.user_id };
  const { error } = await a.admin.from("org_entitlement_overrides").upsert(row, { onConflict: "org_id" });
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "entitlements.override_set", "organization", orgId, { limits: data.limits, features: data.features, note: row.note, expires_at: data.expires_at });
  revalidatePath(`/platform/companies/${orgId}`);
  return { ok: "Override saved. It applies immediately." };
}
export async function clearEntitlementOverride(orgId: string): Promise<R> {
  const a = await platformCtx(["super_admin", "billing"]);
  if (a.error || !a.admin) return { error: a.error };
  const { error } = await a.admin.from("org_entitlement_overrides").delete().eq("org_id", orgId);
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "entitlements.override_cleared", "organization", orgId);
  revalidatePath(`/platform/companies/${orgId}`);
  return { ok: "Override removed; the company is back on its plan limits." };
}

// ───────── Offboarding (super_admin only) ─────────
export async function requestOffboarding(orgId: string, reason: string, graceDays: number): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  const days = Math.floor(Number(graceDays));
  if (!Number.isFinite(days) || days < 7) return { error: "Grace period must be at least 7 days." };
  const { error } = await a.admin.rpc("request_org_offboarding", { p_org: orgId, p_reason: reason, p_by: a.pu!.user_id, p_grace_days: days });
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "org.offboarding_requested", "organization", orgId, { reason, grace_days: days });
  revalidatePath(`/platform/companies/${orgId}`);
  return { ok: `Company suspended. It can be deleted after ${days} days, once a data export has been generated.` };
}
export async function cancelOffboarding(orgId: string): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  const { error } = await a.admin.rpc("cancel_org_offboarding", { p_org: orgId, p_by: a.pu!.user_id });
  if (error) return { error: error.message };
  await audit(a.admin, a.pu!, "org.offboarding_cancelled", "organization", orgId);
  revalidatePath(`/platform/companies/${orgId}`);
  return { ok: "Offboarding cancelled. Reactivate the subscription from the panel above." };
}
export async function purgeCompany(orgId: string, confirmName: string): Promise<R> {
  const a = await platformCtx(["super_admin"]);
  if (a.error || !a.admin) return { error: a.error };
  // Collect login accounts first (profiles disappear with the purge).
  const { data: profs } = await a.admin.from("profiles").select("id").eq("org_id", orgId);
  const { data: counts, error } = await a.admin.rpc("purge_org", { p_org: orgId, p_by: a.pu!.user_id, p_confirm_name: confirmName });
  if (error) return { error: error.message };
  let removed = 0;
  for (const p of (profs ?? []) as any[]) { const r = await a.admin.auth.admin.deleteUser(p.id); if (!r.error) removed++; }
  await audit(a.admin, a.pu!, "org.purged", "organization", orgId, { rows_deleted: counts, login_accounts_removed: removed });
  revalidatePath("/platform/companies");
  return { ok: `Company deleted (${removed} login account${removed === 1 ? "" : "s"} removed).` };
}

// ───────── Webhook replay ─────────
export async function replayWebhook(eventId: string): Promise<R> {
  const a = await platformCtx(["super_admin", "billing"]);
  if (a.error || !a.admin) return { error: a.error };
  const { supabaseBilling } = await import("@/lib/supabase/admin");
  const { settleSaasPayment } = await import("@/lib/saas-settlement");
  const db = supabaseBilling();
  const { data: ev } = await db.from("payment_webhook_events").select("*").eq("provider", "razorpay_saas").eq("event_id", eventId).maybeSingle();
  if (!ev) return { error: "Event not found." };
  if (ev.status !== "failed") return { error: "Only failed events can be replayed." };
  const ref = ev.ref as { order_id?: string; payment_id?: string } | null;
  if (!ref?.order_id || !ref?.payment_id) return { error: "This event predates replay support (no payment reference saved). Settle it from the invoice instead." };
  const r = await settleSaasPayment(db, ref.order_id, ref.payment_id);
  await db.rpc("finish_webhook_event", { p_provider: "razorpay_saas", p_event_id: eventId, p_status: r.status, p_error: r.error ?? null });
  await audit(a.admin, a.pu!, "webhook.replayed", "payment_webhook_event", eventId, { result: r.status, error: r.error });
  revalidatePath("/platform/logs");
  return r.status === "failed" ? { error: `Replay failed: ${r.error}` } : { ok: r.status === "processed" ? "Payment settled." : "Replayed — nothing to settle." };
}
