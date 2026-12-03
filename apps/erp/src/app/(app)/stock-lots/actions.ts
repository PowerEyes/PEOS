"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const done = (p: string, error: any): R => { if (error) return { ok: false, error: clean(error.message) }; revalidatePath(p); return { ok: true }; };
export async function receiveLot(branch: string, product: string, lot: string, expiry: string, qty: number): Promise<R> {
  const { error } = await supabaseServer().rpc("receive_lot", { p_branch: branch, p_product: product, p_lot: lot, p_expiry: expiry || null, p_qty: qty });
  return done("/stock-lots", error);
}
export async function quarantineLot(id: string, on: boolean, reason: string): Promise<R> {
  const { error } = await supabaseServer().rpc("quarantine_lot", { p_id: id, p_on: on, p_reason: reason });
  return done("/stock-lots", error);
}
