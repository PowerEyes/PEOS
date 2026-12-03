"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const done = (p: string, error: any, message?: string): R => { if (error) return { ok: false, error: clean(error.message) }; revalidatePath(p); return { ok: true, message }; };
export async function fulfilLine(line: string, qty: number): Promise<R> {
  const { data, error } = await supabaseServer().rpc("fulfil_sale_line", { p_line: line, p_qty: qty });
  return done("/order-board", error, data === "delivered" ? "All items handed over — order delivered." : "Items handed over.");
}
