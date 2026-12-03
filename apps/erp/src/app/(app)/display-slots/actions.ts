"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const done = (p: string, error: any): R => { if (error) return { ok: false, error: clean(error.message) }; revalidatePath(p); return { ok: true }; };
export async function addSlot(branch: string, f: { floor: string; zone: string; rack: string; tray: string; slot: string }): Promise<R> {
  if (!f.zone || !f.rack || !f.slot) return { ok: false, error: "Zone, rack and slot are required." };
  const { error } = await supabaseServer().from("display_slots").insert({ branch_id: branch, floor: f.floor || "G", zone: f.zone.trim(), rack: f.rack.trim(), tray: f.tray || "1", slot: f.slot.trim() });
  return done("/display-slots", error);
}
export async function assignSlot(branch: string, code: string, unit: string, product: string): Promise<R> {
  const { error } = await supabaseServer().rpc("assign_display_slot", { p_code: code, p_branch: branch, p_unit: unit, p_product: product });
  return done("/display-slots", error);
}
export async function releaseSlot(id: string, reason: string): Promise<R> {
  const { error } = await supabaseServer().rpc("release_display_slot", { p_id: id, p_reason: reason });
  return done("/display-slots", error);
}
