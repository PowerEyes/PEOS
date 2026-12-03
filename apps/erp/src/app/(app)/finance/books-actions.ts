"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { dbError } from "@poweros/business-rules";
import { subscriptionGate } from "@/lib/entitlements";
import { supabaseServer } from "@/lib/supabase/server";

type R = { error?: string; ok?: string; id?: string };

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date");
const money = z.number().finite().min(0);
const r2 = (n: number) => Math.round(n * 100) / 100;
const refresh = () => revalidatePath("/finance");

export async function createAccount(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const s = z.object({
    code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9._-]+$/, "Use letters, numbers, dot, dash or underscore"),
    name: z.string().trim().min(1).max(120),
    type: z.enum(["asset", "liability", "equity", "income", "expense"]),
    parent_id: uuid.optional().nullable(),
    branch_id: uuid.optional().nullable(),
    active: z.boolean().default(true),
  }).safeParse(input);
  if (!s.success) return { error: s.error.issues[0].message };
  const { error } = await supabaseServer().from("chart_of_accounts").insert({
    code: s.data.code.trim().toUpperCase(), name: s.data.name.trim(), type: s.data.type,
    parent_id: s.data.parent_id ?? null, branch_id: s.data.branch_id ?? null, active: s.data.active,
  });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Account created" };
}

export async function createPeriod(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const s = z.object({ name: z.string().trim().min(1).max(80), start_date: date, end_date: date }).safeParse(input);
  if (!s.success) return { error: s.error.issues[0].message };
  if (s.data.end_date < s.data.start_date) return { error: "End date must be on or after the start date" };
  const { error } = await supabaseServer().from("accounting_periods").insert({
    name: s.data.name.trim(), start_date: s.data.start_date, end_date: s.data.end_date,
  });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Accounting period created" };
}

export async function closeAccountingPeriod(id: string): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const s = uuid.safeParse(id);
  if (!s.success) return { error: "Choose an accounting period" };
  const { error } = await supabaseServer().rpc("close_accounting_period", { p_id: s.data });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Period closed" };
}

export async function createJournal(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const s = z.object({
    posting_date: date,
    branch_id: uuid.optional().nullable(),
    period_id: uuid.optional().nullable(),
    reference: z.string().trim().max(120).optional(),
    memo: z.string().trim().max(500).optional(),
    lines: z.array(z.object({
      account_id: uuid, debit: money, credit: money,
      tax_code: z.string().trim().max(40).optional(), branch_id: uuid.optional().nullable(),
    })).min(1),
  }).safeParse(input);
  if (!s.success) return { error: s.error.issues[0].message };
  const lines = s.data.lines.map((l) => ({ ...l, debit: r2(l.debit), credit: r2(l.credit) }));
  for (const l of lines) {
    if ((l.debit > 0) === (l.credit > 0)) return { error: "Each line needs either a debit or a credit, not both" };
  }
  const debit = r2(lines.reduce((a, l) => a + l.debit, 0));
  const credit = r2(lines.reduce((a, l) => a + l.credit, 0));
  if (debit !== credit || debit <= 0) return { error: `Journal is not balanced: debits ${debit}, credits ${credit}` };

  const { data, error } = await supabaseServer().rpc("create_journal", {
    p: {
      posting_date: s.data.posting_date, branch_id: s.data.branch_id ?? null,
      period_id: s.data.period_id ?? null, source_type: "manual",
      reference: s.data.reference || null, memo: s.data.memo || null,
      lines,
    },
  });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Journal draft saved", id: data as string };
}

export async function postJournal(id: string): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const s = uuid.safeParse(id);
  if (!s.success) return { error: "Choose a journal" };
  const { error } = await supabaseServer().rpc("post_journal", { p_id: s.data });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Journal posted" };
}

export async function reverseJournal(id: string): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const s = uuid.safeParse(id);
  if (!s.success) return { error: "Choose a journal" };
  const { data, error } = await supabaseServer().rpc("reverse_journal", { p_id: s.data });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: `Reversal ${data} posted`, id: data as string };
}

export async function createTaxCodeVersion(input: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const s = z.object({
    hsn_sac: z.string().trim().min(1).max(20),
    description: z.string().trim().min(1).max(200),
    rate_type: z.enum(["CGST", "SGST", "IGST", "UTGST"]),
    rate: z.number().finite().min(0).max(100),
    effective_from: date,
    effective_to: date.optional().nullable(),
  }).safeParse(input);
  if (!s.success) return { error: s.error.issues[0].message };
  if (s.data.effective_to && s.data.effective_to < s.data.effective_from) {
    return { error: "Effective-to must be on or after effective-from" };
  }
  const { error } = await supabaseServer().from("tax_code_versions").insert({
    hsn_sac: s.data.hsn_sac.trim(), description: s.data.description.trim(),
    rate_type: s.data.rate_type, rate: s.data.rate,
    effective_from: s.data.effective_from, effective_to: s.data.effective_to || null,
  });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Tax version saved as pending_approval" };
}

export async function approveTaxCodeVersion(id: string): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const s = uuid.safeParse(id);
  if (!s.success) return { error: "Choose a tax version" };
  const { error } = await supabaseServer().rpc("approve_tax_code_version", { p_id: s.data, p_note: null });
  if (error) return { error: dbError(error.message) };
  refresh(); return { ok: "Tax version approved" };
}
