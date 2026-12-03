import { getOrgId, serviceDb } from "@/lib/tenant";
import { OCR_SECRET_PROVIDER, parseOcrSecret, type OcrConfig } from "@poweros/business-rules";
const cache = new Map<string, { at: number; cfg: OcrConfig | null }>();
/** Server-only: this storefront company's AI OCR key (set in ERP Settings), from the service-role-only secrets table. */
export async function getOcrConfig(): Promise<OcrConfig | null> {
  const org = await getOrgId(); const hit = cache.get(org); if (hit && Date.now() - hit.at < 30_000) return hit.cfg;
  const { data } = await serviceDb().from("integration_secrets").select("secret").eq("org_id", org).eq("provider", OCR_SECRET_PROVIDER).maybeSingle();
  const cfg = parseOcrSecret(data?.secret); cache.set(org, { at: Date.now(), cfg }); return cfg;
}
