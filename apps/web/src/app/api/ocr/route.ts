import { NextResponse } from "next/server";
import { rateLimited, tooMany } from "@/lib/ratelimit";
import { OcrError, readPrescription, OCR_CONSENT_VERSION } from "@poweros/business-rules";
import { createClient } from "@supabase/supabase-js";
import { getOrgId } from "@/lib/tenant";
import { getOcrConfig } from "@/lib/ocr-config";

export const runtime = "nodejs";
export const maxDuration = 60;

// Public storefront proxy to the same private PaddleOCR service used by ERP.
// It never forwards client-supplied endpoints or exposes the service token.
export async function POST(req: Request) {
  if (await rateLimited(req, "ocr", 10, 600)) return tooMany();
  const aiCfg = await getOcrConfig().catch(() => null);
  if (aiCfg) {
    let f: File | null = null; let consent = false;
    try { const fd = await req.formData(); f = fd.get("file") as File | null; consent = fd.get("consent") === "1"; } catch {}
    // DPDP: the image goes to a third-party AI only with explicit consent, and every consent is logged (fail closed).
    if (!consent) return NextResponse.json({ error: "Please agree to automatic reading, or enter your prescription manually.", code: "consent_required" }, { status: 400 });
    try {
      const svc = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!svc) throw new Error("not configured");
      const { error } = await createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, svc).from("ai_ocr_consents")
        .insert({ org_id: await getOrgId(), provider: aiCfg.provider, consent_text_version: OCR_CONSENT_VERSION, channel: "storefront" });
      if (error) throw error;
    } catch { return NextResponse.json({ error: "Automatic reading is unavailable right now. Please enter your prescription manually." }, { status: 503 }); }
    if (!f || f.size > 8_000_000) return NextResponse.json({ error: "Upload an image under 8 MB." }, { status: 400 });
    const mime = f.type === "application/pdf" && aiCfg.provider === "gemini" ? "application/pdf" : f.type;
    if (!mime.startsWith("image/") && mime !== "application/pdf") return NextResponse.json({ error: "Please upload a photo of your prescription." }, { status: 400 });
    try {
      const r = await readPrescription(aiCfg, { base64: Buffer.from(await f.arrayBuffer()).toString("base64"), mime });
      // Public endpoint: values only; never provider/model/timing details.
      return NextResponse.json({ values: r.values, flags: [], warnings: r.warnings }, { headers: { "Cache-Control": "no-store" } });
    } catch (e: any) {
      const quota = e instanceof OcrError && e.code === "quota";
      return NextResponse.json({ error: quota ? "Our scanner is busy right now. Please try again in a minute or enter your values manually." : e instanceof OcrError && (e.code === "timeout" || e.code === "unreadable") ? e.message : "We couldn't read this photo. Please enter your values manually." }, { status: quota ? 429 : 422 });
    }
  }
  const endpoint = process.env.OCR_SERVICE_URL?.trim();
  const token = process.env.OCR_SERVICE_TOKEN?.trim();
  if (!endpoint || !token)
    return NextResponse.json(
      { error: "Self-hosted OCR is not configured." },
      { status: 503 },
    );
  let file: File | null = null;
  try {
    file = (await req.formData()).get("file") as File | null;
  } catch {}
  if (!file || !file.type.startsWith("image/") || file.size > 8_000_000)
    return NextResponse.json(
      { error: "Upload an image under 8 MB." },
      { status: 400 },
    );
  const form = new FormData();
  form.set("file", file, file.name || "prescription.jpg");
  try {
    const res = await fetch(
      `${endpoint.replace(/\/$/, "")}/v1/ocr/prescription`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        signal: AbortSignal.timeout(55_000),
        cache: "no-store",
      },
    );
    if (!res.ok)
      return NextResponse.json(
        {
          error:
            "OCR could not process the image. Please enter values manually.",
        },
        { status: res.status === 413 ? 413 : res.status >= 500 ? 503 : 422 },
      );
    return NextResponse.json(await res.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: "The internal OCR service is unavailable." },
      { status: 503 },
    );
  }
}
