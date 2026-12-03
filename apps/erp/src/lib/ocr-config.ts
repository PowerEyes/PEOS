import { serviceClient } from "@/lib/doclinks";
import { OCR_SECRET_PROVIDER, parseOcrSecret, type OcrConfig } from "@poweros/business-rules";
const cache = new Map<string, { at: number; cfg: OcrConfig | null }>();
export const dropOcrCache = (orgId: string) => cache.delete(orgId);
/** Server-only: the company's AI OCR key lives in integration_secrets (service role only). */
export async function getOcrConfig(orgId: string): Promise<OcrConfig | null> {
  const hit = cache.get(orgId); if (hit && Date.now() - hit.at < 30_000) return hit.cfg;
  const { data } = await serviceClient().from("integration_secrets").select("secret").eq("org_id", orgId).eq("provider", OCR_SECRET_PROVIDER).maybeSingle();
  const cfg = parseOcrSecret(data?.secret); cache.set(orgId, { at: Date.now(), cfg }); return cfg;
}
