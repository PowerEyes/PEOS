"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const num = (v: unknown) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
const KEYS = ["pd_far_total","pd_far_od","pd_far_os","pd_near","seg_height_od","seg_height_os","fit_height_od","fit_height_os","vertex_distance","pantoscopic_tilt","wrap_angle","frame_a","frame_b","frame_dbl"];
export async function saveMeasurement(f: Record<string, string>): Promise<R> {
  if (!f.customer_id) return { ok: false, error: "Pick a customer." };
  const row: any = { customer_id: f.customer_id, branch_id: f.branch_id || null, notes: f.notes || null };
  for (const k of KEYS) row[k] = num(f[k]);
  const { error } = await supabaseServer().from("optical_measurements").insert(row);
  if (error) return { ok: false, error: clean(error.message).replace(/violates check constraint.*/, "values are out of range or PD right + left differs from total by more than 1 mm") };
  revalidatePath("/measurements"); return { ok: true, message: "Measurement saved." };
}
