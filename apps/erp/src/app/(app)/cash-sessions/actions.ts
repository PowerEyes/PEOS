"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";

type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");

export async function openSession(branchId: string, openingFloat: number): Promise<R> {
  if (!branchId || !(openingFloat >= 0)) return { ok: false, error: "Choose a branch and enter the opening float." };
  const { error } = await supabaseServer().rpc("open_cash_session", { p_branch: branchId, p_float: openingFloat });
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/cash-sessions"); return { ok: true };
}
export async function closeSession(id: string, counted: number, reason: string): Promise<R> {
  if (!(counted >= 0)) return { ok: false, error: "Enter the cash you counted." };
  const { data, error } = await supabaseServer().rpc("close_cash_session", { p_id: id, p_counted: counted, p_reason: reason || null });
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/cash-sessions");
  return { ok: true, message: data === "pending_approval" ? "Variance recorded — a manager must approve before this session closes." : "Session closed." };
}
export async function approveSession(id: string): Promise<R> {
  const { error } = await supabaseServer().rpc("approve_cash_session", { p_id: id });
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/cash-sessions"); return { ok: true };
}
