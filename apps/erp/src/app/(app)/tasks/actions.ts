"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
export async function createTask(f: { title: string; detail: string; assignee: string; due: string; evidence: boolean }): Promise<R> {
  if (!f.title.trim()) return { ok: false, error: "Enter a title." };
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const { error } = await sb.from("tasks").insert({ title: f.title.trim(), detail: f.detail || null, assignee: f.assignee || user?.id, due_date: f.due || null, require_evidence: f.evidence });
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/tasks"); return { ok: true };
}
export async function setTaskStatus(id: string, status: "open" | "blocked" | "done", note: string): Promise<R> {
  const patch: any = { status };
  if (status === "blocked") patch.blocked_reason = note;
  if (status === "done" && note) patch.evidence_url = note;
  const { error } = await supabaseServer().from("tasks").update(patch).eq("id", id);
  if (error) return { ok: false, error: clean(error.message) };
  revalidatePath("/tasks"); return { ok: true };
}
