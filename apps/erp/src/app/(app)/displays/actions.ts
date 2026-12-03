"use server";
import { subscriptionGate } from "@/lib/entitlements";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dbError } from "@poweros/business-rules";
import { supabaseServer } from "@/lib/supabase/server";

type R = { error?: string; ok?: string; id?: string; data?: any };
const uuid = z.string().uuid();
const branch = z.string().uuid();

async function ctx(permission: "catalogue_edit" | "stock_adjust", branchId?: string) {
  const sb = supabaseServer(), { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: "Sign in to manage displays." } as const;
  const { data: allowed } = await sb.rpc("has_perm", { p: permission });
  if (!allowed) return { error: permission === "stock_adjust" ? "You do not have permission to move display stock." : "You do not have permission to configure displays." } as const;
  if (branchId) {
    const { data: can } = await sb.rpc("can_access_branch", { b: branchId });
    if (!can) return { error: "You do not have access to that branch." } as const;
  }
  return { sb } as const;
}
const refresh = () => { revalidatePath("/displays"); revalidatePath("/inventory"); };

const nodeInput = z.object({
  branch_id: branch, level: z.enum(["floor", "zone", "wall", "rack", "shelf", "slot"]),
  parent_id: uuid.nullable().optional(), code: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(120), display_type: z.enum(["men", "women", "kids", "sunglasses", "mixed"]).default("mixed"),
  capacity: z.number().int().min(0).max(100000).nullable().optional(),
  width_mm: z.number().int().min(0).nullable().optional(), height_mm: z.number().int().min(0).nullable().optional(),
  depth_mm: z.number().int().min(0).nullable().optional(), qr_token: z.string().trim().max(120).nullable().optional(),
  position: z.number().int().min(0).max(9999).optional(),
});
export async function createDisplayNode(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const p = nodeInput.safeParse(input); if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid display node." };
  const c = await ctx("catalogue_edit", p.data.branch_id); if ("error" in c) return c;
  const { data: id, error } = await c.sb.rpc("display_create_node", { p: p.data });
  if (error || !id) return { error: dbError(error?.message ?? "Could not create display node.") };
  refresh(); return { ok: "Display node created", id };
}

const slotInput = z.object({
  slot_id: uuid, capacity: z.number().int().min(1).max(100000).optional(),
  width_mm: z.number().int().min(0).nullable().optional(), height_mm: z.number().int().min(0).nullable().optional(),
  depth_mm: z.number().int().min(0).nullable().optional(), qr_token: z.string().trim().max(120).nullable().optional(),
  is_active: z.boolean().optional(),
});
export async function updateDisplaySlot(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const p = slotInput.safeParse(input); if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid slot." };
  const c = await ctx("catalogue_edit"); if ("error" in c) return c;
  const { error } = await c.sb.rpc("display_update_slot", { p: p.data });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Slot updated" };
}

export async function scanDisplay(code: string, source: "manual" | "barcode" | "camera" = "manual", branchId?: string): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const value = code.trim(); if (!value) return { error: "Scan or enter a frame or slot code." };
  const c = await ctx("stock_adjust"); if ("error" in c) return c;
  const { data, error } = await c.sb.rpc("display_scan", {
    p_code: value.toUpperCase(), p_source: source, p_branch: branchId ?? null,
  });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Scanned", data };
}

const placeInput = z.object({
  branch_id: branch, slot_id: uuid, variant_id: uuid.optional(),
  physical_unit_ref: z.string().trim().min(1).max(160), note: z.string().trim().max(300).nullable().optional(),
});
export async function placeDisplayUnit(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const p = placeInput.safeParse(input); if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid placement." };
  const c = await ctx("stock_adjust", p.data.branch_id); if ("error" in c) return c;
  const { data: id, error } = await c.sb.rpc("display_place", { p: p.data });
  if (error || !id) return { error: dbError(error?.message ?? "Could not place the unit.") };
  refresh(); return { ok: "Frame placed", id };
}

const moveInput = z.object({ branch_id: branch, placement_id: uuid, target_slot_id: uuid, note: z.string().trim().max(300).nullable().optional() });
export async function moveDisplayPlacement(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const p = moveInput.safeParse(input); if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid move." };
  const c = await ctx("stock_adjust", p.data.branch_id); if ("error" in c) return c;
  const { data: id, error } = await c.sb.rpc("display_move", { p: p.data });
  if (error || !id) return { error: dbError(error?.message ?? "Could not move the unit.") };
  refresh(); return { ok: "Frame moved", id };
}

const removeInput = z.object({
  branch_id: branch, placement_id: uuid, disposition: z.enum(["backroom", "sale", "damage"]),
  source_document: z.string().trim().max(120).nullable().optional(), note: z.string().trim().max(300).nullable().optional(),
});
export async function removeDisplayPlacement(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const p = removeInput.safeParse(input); if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid removal." };
  const c = await ctx("stock_adjust", p.data.branch_id); if ("error" in c) return c;
  const { error } = await c.sb.rpc("display_remove", { p: p.data });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Frame removed from slot" };
}

const batchInput = z.object({
  branch_id: branch, slot_id: uuid, variant_id: uuid.optional(),
  codes: z.array(z.string().trim().min(1).max(160)).min(1).max(50), note: z.string().trim().max(300).nullable().optional(),
});
export async function batchPlaceDisplay(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const p = batchInput.safeParse(input); if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid batch." };
  const c = await ctx("stock_adjust", p.data.branch_id); if ("error" in c) return c;
  const payload = { ...p.data, codes: p.data.codes.map((code) => code.toUpperCase()) };
  const { data, error } = await c.sb.rpc("display_batch_place", { p: payload });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: `${data?.placed ?? 0} frame(s) placed`, data };
}

const quickInput = z.object({
  branch_id: branch, slot_id: uuid, variant_id: uuid,
  count: z.number().int().min(1).max(50), note: z.string().trim().max(300).nullable().optional(),
});
export async function quickFillDisplay(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const p = quickInput.safeParse(input); if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid quick fill." };
  const c = await ctx("stock_adjust", p.data.branch_id); if ("error" in c) return c;
  const { data, error } = await c.sb.rpc("display_quick_fill", { p: p.data });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: `${data?.placed ?? 0} frame(s) placed`, data };
}

export async function saveDisplayLayout(branchId: string, layout: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  if (!uuid.safeParse(branchId).success) return { error: "Invalid branch." };
  if (!layout || typeof layout !== "object" || Array.isArray(layout)) return { error: "Layout must be a JSON object." };
  const c = await ctx("catalogue_edit", branchId); if ("error" in c) return c;
  const { data: { user } } = await c.sb.auth.getUser();
  const { error } = await c.sb.from("display_layout_settings")
    .update({ layout, updated_by: user?.id ?? null })
    .eq("branch_id", branchId);
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Layout saved" };
}
