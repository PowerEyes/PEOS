"use server";
import { revalidatePath } from "next/cache";
import { adminCtx } from "@/lib/admin-guard";
import { serviceClient } from "@/lib/doclinks";
import { dropOcrCache, getOcrConfig } from "@/lib/ocr-config";
import { OCR_PROVIDERS, OCR_SECRET_PROVIDER, OcrError, pingProvider, type OcrProvider } from "@poweros/business-rules";
type R = { ok?: string; error?: string };

export async function saveOcrConfig(input: { provider: string; apiKey: string; model: string }): Promise<R> {
  const a = await adminCtx(); if (!a) return { error: "Only the owner or an admin can change this." };
  if (!(input.provider in OCR_PROVIDERS)) return { error: "Pick a provider." };
  const provider = input.provider as OcrProvider; const model = input.model.trim().slice(0, 100) || OCR_PROVIDERS[provider].defaultModel;
  if (!/^[\w./:-]+$/.test(model)) return { error: "Model name has invalid characters." };
  // Blank key = keep the existing one (lets you change provider/model without re-pasting).
  let key = input.apiKey.trim();
  if (!key) { const cur = await getOcrConfig(a.orgId); if (!cur) return { error: "Paste your API key." }; key = cur.api_key; }
  if (key.length < 16 || key.length > 300 || /\s/.test(key)) return { error: "That does not look like an API key." };
  try { await pingProvider({ provider, api_key: key, model }); } catch (e: any) { return { error: e instanceof OcrError ? e.message : "Could not verify the key." }; }
  const { error } = await serviceClient().from("integration_secrets").upsert({ org_id: a.orgId, provider: OCR_SECRET_PROVIDER, secret: { provider, api_key: key, model }, account_label: `${OCR_PROVIDERS[provider].label.split(" (")[0]} · ${model}`, connected_at: new Date().toISOString() });
  if (error) return { error: error.message };
  dropOcrCache(a.orgId); revalidatePath("/settings/ai-ocr"); revalidatePath("/settings/integrations");
  return { ok: "Saved. Prescription scanning is now live on the website and in the ERP." };
}

export async function removeOcrConfig(): Promise<R> {
  const a = await adminCtx(); if (!a) return { error: "Only the owner or an admin can change this." };
  const { error } = await serviceClient().from("integration_secrets").delete().eq("org_id", a.orgId).eq("provider", OCR_SECRET_PROVIDER);
  if (error) return { error: error.message };
  dropOcrCache(a.orgId); revalidatePath("/settings/ai-ocr"); revalidatePath("/settings/integrations");
  return { ok: "AI key removed. Scanning is off until you add a new key." };
}
