"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const done = (p: string, error: any): R => { if (error) return { ok: false, error: clean(error.message) }; revalidatePath(p); return { ok: true }; };
export async function reverseMovement(id: number, reason: string): Promise<R> {
  const { error } = await supabaseServer().rpc("reverse_stock_movement", { p_id: id, p_reason: reason });
  return done("/stock-ledger", error);
}
