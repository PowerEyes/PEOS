// Prescription OCR through a free vision-AI provider. Pure + fetch only, so ERP and storefront share it.
// Providers (all have a free tier): Google Gemini, Groq, OpenRouter (":free" models).
import type { RxValues } from "./rx";

export type OcrProvider = "gemini" | "groq" | "openrouter";
export type OcrConfig = { provider: OcrProvider; api_key: string; model?: string };

export const OCR_PROVIDERS: Record<OcrProvider, { label: string; defaultModel: string; keyUrl: string; note: string }> = {
  gemini: { label: "Google Gemini (recommended, free)", defaultModel: "gemini-2.5-flash", keyUrl: "https://aistudio.google.com/apikey", note: "Free key from Google AI Studio. Fast and accurate on handwriting." },
  groq: { label: "Groq (free)", defaultModel: "meta-llama/llama-4-scout-17b-16e-instruct", keyUrl: "https://console.groq.com/keys", note: "Free key; very fast Llama vision model." },
  openrouter: { label: "OpenRouter (free models)", defaultModel: "google/gemma-3-27b-it:free", keyUrl: "https://openrouter.ai/keys", note: "Use a model whose id ends in :free and supports images." },
};

export const OCR_PROMPT = `You read optical prescriptions (eyeglass Rx) from a photo or scan.
Return ONLY JSON: {"is_prescription":boolean,"od":{"sph":n,"cyl":n,"axis":n,"add":n},"os":{"sph":n,"cyl":n,"axis":n,"add":n},"pd_far":n,"pd_near":n,"notes":string}
Rules: OD/RE/R = right eye, OS/LE/L = left eye. Numbers are decimals with sign (e.g. -2.25, +1.50); "PL"/"Plano"/"DS" = 0.
cyl is the cylinder, axis is degrees 0-180, add is the reading addition (positive). pd = pupillary distance in mm.
Use null for anything not clearly printed or written; never guess or invent. If the image is not a prescription set is_prescription=false and use nulls.`;

export class OcrError extends Error { code: "auth" | "quota" | "model" | "timeout" | "bad" | "unreadable"; constructor(code: "auth" | "quota" | "model" | "timeout" | "bad" | "unreadable", message: string) { super(message); this.code = code; } }

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "string") { const s = v.trim().toLowerCase(); if (["pl", "plano", "ds", "nil", "-", "balance", "bal"].includes(s)) return 0; v = s.replace(/[^\d.+-]/g, ""); }
  const n = Number(v); return Number.isFinite(n) ? n : null;
};
const q25 = (n: number) => Math.round(n * 4) / 4;

/** Turn the model's raw JSON into validated RxValues + flags. Out-of-range values are dropped, never "corrected" silently. */
export function normalizeOcr(raw: any): { values: RxValues; flags: string[]; warnings: string[]; isPrescription: boolean } {
  const flags: string[] = []; const warnings: string[] = [];
  const eye = (src: any, side: string) => {
    const e = { sph: null as number | null, cyl: null as number | null, axis: null as number | null, add: null as number | null, va_dist: "", va_near: "" };
    const set = (k: "sph" | "cyl" | "add", lo: number, hi: number) => { const n = num(src?.[k]); if (n === null) return; if (n < lo || n > hi) { warnings.push(`${side.toUpperCase()} ${k.toUpperCase()} ${n} looks wrong and was left blank.`); return; } e[k] = q25(n); };
    set("sph", -20, 20); set("cyl", -8, 8); set("add", 0.25, 4);
    const ax = num(src?.axis); if (ax !== null) { if (ax < 0 || ax > 180) warnings.push(`${side.toUpperCase()} AXIS ${ax} looks wrong and was left blank.`); else e.axis = Math.round(ax); }
    if (e.cyl !== null && e.cyl !== 0 && e.axis === null) warnings.push(`${side.toUpperCase()} has a cylinder but no axis was read - please check.`);
    if (e.cyl === 0) e.axis = null;
    return e;
  };
  const pd = (v: unknown) => { const n = num(v); return n !== null && n >= 20 && n <= 80 ? Math.round(n * 2) / 2 : null; };
  const values: RxValues = { od: eye(raw?.od, "od"), os: eye(raw?.os, "os"), pd_far: pd(raw?.pd_far), pd_near: pd(raw?.pd_near) };
  const isPrescription = raw?.is_prescription !== false;
  if (!isPrescription) warnings.push("This does not look like a prescription.");
  const any = [values.od, values.os].some((e) => e.sph !== null || e.cyl !== null || e.axis !== null || e.add !== null);
  if (isPrescription && !any) warnings.push("No values could be read. Try a clearer, well-lit photo.");
  if (typeof raw?.notes === "string" && raw.notes.trim()) warnings.push(raw.notes.trim().slice(0, 200));
  return { values, flags, warnings, isPrescription };
}

const parseJson = (t: string): any => {
  const s = t.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(s); } catch { const m = s.match(/\{[\s\S]*\}/); if (m) { try { return JSON.parse(m[0]); } catch { /* fall through */ } } }
  throw new OcrError("unreadable", "The AI reply could not be understood. Please try again.");
};

async function post(url: string, init: RequestInit, ms: number): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms), cache: "no-store" }); }
    catch (e: any) { if (e?.name === "TimeoutError" || e?.name === "AbortError") throw new OcrError("timeout", "The scan took too long. Please try again."); throw new OcrError("bad", "Could not reach the AI service."); }
    if ((res.status === 503 || res.status === 500) && attempt === 0) { await new Promise((r) => setTimeout(r, 500)); continue; }
    return res;
  }
}
const httpError = async (res: Response, provider: string): Promise<never> => {
  let detail = ""; try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
  if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key|API_KEY/i.test(detail))) throw new OcrError("auth", `${provider} rejected the API key. Check it in ERP Settings > AI prescription reader.`);
  if (res.status === 429) throw new OcrError("quota", "The free AI quota is busy right now. Please try again in a minute or enter values manually.");
  if (res.status === 404) throw new OcrError("model", `${provider} model not found. Check the model name in ERP Settings.`);
  throw new OcrError("bad", `${provider} error (${res.status}). ${detail}`.trim());
};

/** Low-level call. imageBase64 omitted = text-only ping used by the settings "Test" button. */
export async function runVision(cfg: OcrConfig, prompt: string, image?: { base64: string; mime: string }, timeoutMs = 25_000): Promise<string> {
  const p = OCR_PROVIDERS[cfg.provider]; if (!p) throw new OcrError("bad", "Unknown AI provider.");
  const model = (cfg.model || p.defaultModel).trim();
  if (cfg.provider === "gemini") {
    const gen: any = { temperature: 0, responseMimeType: "application/json" };
    if (/^gemini-2\.5-flash/.test(model) && !/lite/.test(model)) gen.thinkingConfig = { thinkingBudget: 0 }; // no "thinking" = much faster
    const parts: any[] = [{ text: prompt }]; if (image) parts.push({ inline_data: { mime_type: image.mime, data: image.base64 } });
    const res = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": cfg.api_key }, body: JSON.stringify({ contents: [{ parts }], generationConfig: gen }) }, timeoutMs);
    if (!res.ok) await httpError(res, "Gemini");
    const j: any = await res.json(); const t = j?.candidates?.[0]?.content?.parts?.map((x: any) => x.text ?? "").join("") ?? "";
    if (!t) throw new OcrError("unreadable", "The AI returned nothing. Try a clearer photo.");
    return t;
  }
  const base = cfg.provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions";
  const content: any[] = [{ type: "text", text: prompt }]; if (image) content.push({ type: "image_url", image_url: { url: `data:${image.mime};base64,${image.base64}` } });
  const body: any = { model, temperature: 0, max_tokens: 600, messages: [{ role: "user", content }] };
  if (cfg.provider === "groq") body.response_format = { type: "json_object" };
  const res = await post(base, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${cfg.api_key}` }, body: JSON.stringify(body) }, timeoutMs);
  if (!res.ok) await httpError(res, p.label.split(" ")[0]);
  const j: any = await res.json(); const t = j?.choices?.[0]?.message?.content ?? "";
  if (!t) throw new OcrError("unreadable", "The AI returned nothing. Try a clearer photo.");
  return t;
}

export async function readPrescription(cfg: OcrConfig, image: { base64: string; mime: string }) {
  const t0 = Date.now(); const n = normalizeOcr(parseJson(await runVision(cfg, OCR_PROMPT, image)));
  return { values: n.values, flags: n.flags, warnings: n.warnings, confidence: {}, quality: null, provider: cfg.provider, ms: Date.now() - t0, isPrescription: n.isPrescription };
}

/** Settings "Test": proves the key + model work (text only, a few tokens). */
export async function pingProvider(cfg: OcrConfig): Promise<void> { parseJson(await runVision(cfg, 'Reply with exactly {"ok":true}', undefined, 15_000)); }

export const OCR_SECRET_PROVIDER = "ai_ocr";
export function parseOcrSecret(s: any): OcrConfig | null {
  if (!s || typeof s.api_key !== "string" || !s.api_key || !(s.provider in OCR_PROVIDERS)) return null;
  return { provider: s.provider, api_key: s.api_key, model: typeof s.model === "string" ? s.model : undefined };
}
