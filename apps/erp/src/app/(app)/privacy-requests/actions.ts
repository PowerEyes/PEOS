"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const num = (v: unknown) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
export async function createRequest(kind: string, details: string, customerId: string | null): Promise<R> {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { ok: false, error: "Sign in again." };
  const { error } = await sb.from("privacy_requests").insert({ kind, details: details || null, customer_id: customerId, requested_by: user.id });
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/privacy-requests"); return { ok: true, message: "Request logged. It must be answered within 30 days." };
}
export async function resolveRequest(id: string, status: string, note: string): Promise<R> {
  const { error } = await supabaseServer().rpc("resolve_privacy_request", { p_id: id, p_status: status, p_note: note || null });
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/privacy-requests"); return { ok: true };
}
