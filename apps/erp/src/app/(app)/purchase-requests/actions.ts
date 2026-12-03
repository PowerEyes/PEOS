"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const done = (p: string, error: any, message?: string): R => { if (error) return { ok: false, error: clean(error.message) }; revalidatePath(p); return { ok: true, message }; };
export async function createRequest(f: { branch: string; title: string; supplier: string; lines: { description: string; qty: number; rate: number; tax_pct: number }[] }): Promise<R> {
  const lines = f.lines.filter((l) => l.description.trim() && l.qty > 0);
  if (!f.title.trim() || !lines.length) return { ok: false, error: "Add a title and at least one line." };
  const sb = supabaseServer(); const { data: { user } } = await sb.auth.getUser();
  const { error } = await sb.from("purchase_requests").insert({ branch_id: f.branch, title: f.title.trim(), supplier_name: f.supplier || null, lines, requested_by: user?.id });
  return done("/purchase-requests", error);
}
export async function submitRequest(id: string): Promise<R> { return done("/purchase-requests", (await supabaseServer().rpc("submit_purchase_request", { p_id: id })).error); }
export async function decideRequest(id: string, approve: boolean, note: string): Promise<R> { return done("/purchase-requests", (await supabaseServer().rpc("decide_purchase_request", { p_id: id, p_approve: approve, p_note: note || null })).error); }
export async function convertRequest(id: string): Promise<R> { return done("/purchase-requests", (await supabaseServer().rpc("convert_purchase_request", { p_id: id })).error, "Purchase order drafted — approve it under Purchases."); }
