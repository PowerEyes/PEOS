"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dbError } from "@poweros/business-rules";
import { supabaseServer } from "@/lib/supabase/server";
import { subscriptionGate } from "@/lib/entitlements";

type R = { error?: string; ok?: string };

async function clinicalAdminCtx() {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: "Not authenticated" as string };
  const { data: profile } = await sb.from("profiles").select("role_key, org_id").eq("id", user.id).single();
  if (!["owner", "admin"].includes(profile?.role_key ?? "")) return { error: "Only owners and admins can change clinical settings." as string };
  if (!profile?.org_id) return { error: "No organisation linked to your account." as string };
  return { sb, orgId: profile.org_id as string, userId: user.id as string };
}

const configSchema = z.object({
  sph_min: z.number().finite(), sph_max: z.number().finite(), sph_step: z.number().positive(),
  cyl_min: z.number().finite(), cyl_max: z.number().finite(), cyl_step: z.number().positive(),
  add_min: z.number().finite(), add_max: z.number().finite(), add_step: z.number().positive(),
  axis_min: z.number().int().min(0).max(180), axis_max: z.number().int().min(0).max(180),
  add_age_warning_age: z.number().int().min(0).max(120),
  expiry_warn_days: z.number().int().min(0).max(3650),
  expiry_expired_days: z.number().int().min(0).max(3650),
  approval_status: z.enum(["draft", "pending_clinician_signoff", "clinician_approved"]).optional(),
}).refine((v) => v.sph_min <= v.sph_max, { message: "SPH min must be <= max" })
  .refine((v) => v.cyl_min <= v.cyl_max, { message: "CYL min must be <= max" })
  .refine((v) => v.add_min <= v.add_max, { message: "ADD min must be <= max" })
  .refine((v) => v.axis_min <= v.axis_max, { message: "Axis min must be <= max" });

export async function getRxValidationConfig(): Promise<{ error?: string; config?: any; cases?: any[] }> {
  const ctx = await clinicalAdminCtx();
  if (ctx.error || !ctx.sb) return { error: ctx.error };
  const [cfgRes, caseRes] = await Promise.all([
    ctx.sb.from("rx_validation_config").select("*").eq("org_id", ctx.orgId).order("effective_from", { ascending: false }).limit(1).maybeSingle(),
    ctx.sb.from("clinical_validation_cases").select("*").eq("org_id", ctx.orgId).order("case_key"),
  ]);
  if (cfgRes.error) return { error: dbError(cfgRes.error.message) };
  if (caseRes.error) return { error: dbError(caseRes.error.message) };
  return { config: cfgRes.data ?? null, cases: (caseRes.data ?? []) as any[] };
}

export async function saveRxValidationConfig(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const ctx = await clinicalAdminCtx();
  if (ctx.error || !ctx.sb) return { error: ctx.error };
  const p = configSchema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid configuration" };
  // Never fabricate clinician approval. If client requests clinician_approved, store as pending_clinician_signoff.
  const approvalStatus = p.data.approval_status === "clinician_approved" ? "pending_clinician_signoff" : (p.data.approval_status ?? "pending_clinician_signoff");
  const row = {
    org_id: ctx.orgId,
    sph_min: p.data.sph_min, sph_max: p.data.sph_max, sph_step: p.data.sph_step,
    cyl_min: p.data.cyl_min, cyl_max: p.data.cyl_max, cyl_step: p.data.cyl_step,
    add_min: p.data.add_min, add_max: p.data.add_max, add_step: p.data.add_step,
    axis_min: p.data.axis_min, axis_max: p.data.axis_max,
    add_age_warning_age: p.data.add_age_warning_age,
    expiry_warn_days: p.data.expiry_warn_days,
    expiry_expired_days: p.data.expiry_expired_days,
    approval_status: approvalStatus,
    clinician_approved_by: null,
    clinician_approved_at: null,
    effective_from: new Date().toISOString(),
    created_by: ctx.userId,
    updated_at: new Date().toISOString(),
  };
  const { error } = await ctx.sb.from("rx_validation_config").insert(row as any);
  if (error) return { error: dbError(error.message) };
  revalidatePath("/settings");
  revalidatePath("/prescriptions");
  return { ok: "Rx validation configuration saved. Clinician sign-off is still required before clinical approval." };
}