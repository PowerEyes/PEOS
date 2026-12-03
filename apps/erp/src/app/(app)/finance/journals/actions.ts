"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (m: string) => m.replace(/^.*?(ERROR:\s*)/, "");
const done = (message?: string): R => { revalidatePath("/finance/journals"); return { ok: true, message }; };

export async function seedAccounts(): Promise<R> {
  const { error } = await supabaseServer().rpc("seed_gl_accounts");
  return error ? { ok: false, error: clean(error.message) } : done("Default chart of accounts is ready.");
}
export async function postSimpleJournal(date: string, debit: string, credit: string, amount: number, memo: string): Promise<R> {
  if (!(amount > 0)) return { ok: false, error: "Enter an amount above zero." };
  if (!debit || !credit || debit === credit) return { ok: false, error: "Choose two different accounts." };
  const { error } = await supabaseServer().rpc("post_journal", {
    p_date: date, p_reference: "MANUAL", p_memo: memo || null,
    p_lines: [{ account: debit, debit: amount }, { account: credit, credit: amount }],
  });
  return error ? { ok: false, error: clean(error.message) } : done("Journal posted.");
}
export async function reverseJournal(id: string, reason: string): Promise<R> {
  const { error } = await supabaseServer().rpc("reverse_journal", { p_id: id, p_reason: reason });
  return error ? { ok: false, error: clean(error.message) } : done("Reversal posted.");
}
export async function closePeriod(start: string, end: string): Promise<R> {
  if (!start || !end || end < start) return { ok: false, error: "Choose a valid period." };
  const { error } = await supabaseServer().rpc("close_accounting_period", { p_start: start, p_end: end });
  return error ? { ok: false, error: clean(error.message) } : done("Period closed. Entries in it can no longer be posted.");
}
