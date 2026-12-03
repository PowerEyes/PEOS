"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const done = (p: string, error: any, message?: string): R => { if (error) return { ok: false, error: clean(error.message) }; revalidatePath(p); return { ok: true, message }; };
export async function adjustPower(f: { branch: string; item: string; kind: "package" | "product"; sph: number; cyl: number; axis: number; add: number; delta: number; reason: string; note: string }): Promise<R> {
  const { error } = await supabaseServer().rpc("adjust_power_stock", { p_branch: f.branch, p_package: f.kind === "package" ? f.item : null, p_product: f.kind === "product" ? f.item : null, p_sph: f.sph, p_cyl: f.cyl, p_axis: f.axis, p_add: f.add, p_delta: f.delta, p_reason: f.reason, p_note: f.note || null });
  return done("/lens-stock", error);
}
