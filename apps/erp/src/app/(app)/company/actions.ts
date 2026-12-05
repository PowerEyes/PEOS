"use server";
import { revalidatePath } from "next/cache";
import { subscriptionGate } from "@/lib/entitlements";
import {
  normalizeBranding,
  normalizeDocuments,
  normalizePolicies,
} from "@/lib/company-profile";
import { adminCtx, putKeys } from "../settings-actions";
import type { SettingsActor } from "../settings/governance";

type R = { error?: string; ok?: string };

// Company profile mutations (plan ┬º6 /company/*). All three share the settings
// admin gate + subscription write gate, normalise through src/lib/company-profile
// and land in org_settings through the governed settings writer.

async function companyCtx(): Promise<
  R & { sb: any; orgId: string; actor: SettingsActor }
> {
  const a = await adminCtx();
  if (a.error || !a.sb || !a.orgId || !a.userId)
    return { error: a.error ?? "Not authenticated" } as R & {
      sb: any; orgId: string; actor: SettingsActor;
    };
  return {
    sb: a.sb,
    orgId: a.orgId,
    actor: {
      orgId: a.orgId,
      userId: a.userId,
      role: a.role ?? "staff",
      name: a.name ?? null,
    },
  };
}

function writeOutcome(
  result: { error?: string; proposed?: string[] },
  message: string,
): R {
  if (result.error) return { error: result.error };
  if (result.proposed?.length)
    return {
      ok: `${message} ${result.proposed.length} change request${result.proposed.length === 1 ? "" : "s"} sent for owner approval.`,
    };
  return { ok: message };
}

export async function saveCompanyDocuments(data: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await companyCtx();
  if ("error" in a && a.error) return { error: a.error };
  const docs = normalizeDocuments(data);
  if (!docs) return { error: "Those documents are invalid ΓÇö check titles and dates (YYYY-MM-DD)." };
  const written = await putKeys(a.sb, a.orgId, [["company_documents", docs]], {
    actor: a.actor,
    source: "company-documents",
  });
  revalidatePath("/company/docs");
  revalidatePath("/company");
  return writeOutcome(written, `Saved ${docs.length} document${docs.length === 1 ? "" : "s"}.`);
}

export async function saveBranding(data: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await companyCtx();
  if ("error" in a && a.error) return { error: a.error };
  const b = normalizeBranding(data);
  if (!b) return { error: "Enter a logo URL (https://ΓÇª or /ΓÇª) and 6-digit hex colours like #0A2240." };
  const written = await putKeys(a.sb, a.orgId, [
    ["brand_logo_url", b.logo_url],
    ["brand_primary", b.primary],
    ["brand_accent", b.accent],
  ], { actor: a.actor, source: "company-branding" });
  revalidatePath("/company/branding");
  revalidatePath("/company");
  return writeOutcome(written, "Branding saved.");
}

export async function savePolicies(data: unknown): Promise<R> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await companyCtx();
  if ("error" in a && a.error) return { error: a.error };
  const p = normalizePolicies(data);
  if (!p) return { error: "Policy texts are too long ΓÇö keep each under 4,000 characters." };
  const written = await putKeys(a.sb, a.orgId, [
    ["policy_returns", p.returns],
    ["policy_warranty", p.warranty],
    ["policy_privacy", p.privacy],
  ], { actor: a.actor, source: "company-policies" });
  revalidatePath("/company/policies");
  revalidatePath("/company");
  return writeOutcome(written, "Policies saved.");
}
