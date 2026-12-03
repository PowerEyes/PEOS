"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const num = (v: unknown) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
export async function createRx(f: Record<string, string>, fit: boolean): Promise<R> {
  if (!f.customer_id) return { ok: false, error: "Pick a customer." };
  const row: any = { customer_id: f.customer_id, branch_id: f.branch_id || null, brand: f.brand || null, modality: f.modality || null, fit_assessed: fit, fit_notes: f.fit_notes || null, review_due: f.review_due || null, valid_till: f.valid_till || null };
  for (const e of ["od", "os"]) for (const k of ["sph", "cyl", "axis", "bc", "dia"]) row[`${e}_${k}`] = num(f[`${e}_${k}`]);
  for (const e of ["od", "os"]) row[`${e}_add`] = f[`${e}_add`] || null;
  const { error } = await supabaseServer().from("contact_lens_rx").insert(row);
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/contact-lens-rx"); return { ok: true, message: "Saved — awaiting optometrist approval." };
}
export async function reviewRx(id: string, status: "approved" | "rejected"): Promise<R> {
  const { error } = await supabaseServer().rpc("set_contact_rx_review", { p_id: id, p_status: status });
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/contact-lens-rx"); return { ok: true };
}
