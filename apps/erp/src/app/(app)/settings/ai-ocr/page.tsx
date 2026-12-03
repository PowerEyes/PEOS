import { redirect } from "next/navigation";
import { adminCtx } from "@/lib/admin-guard";
import { OcrForm } from "./view";
export const dynamic = "force-dynamic";
export default async function AiOcrPage() {
  const a = await adminCtx(); if (!a) redirect("/");
  const { data: st } = await a.sb.rpc("integration_status", { p_provider: "ai_ocr" });
  const s = (Array.isArray(st) ? st[0] : st) as any;
  return (<div className="mx-auto max-w-2xl space-y-4">
    <div><h1 className="text-xl font-semibold">AI prescription reader</h1>
      <p className="text-sm text-slate-500">Reads prescription photos with a free AI key. Used by the website’s “Choose lenses” upload and by New Prescription in the ERP. The key is stored server-side only and never sent to browsers.</p></div>
    <OcrForm connected={Boolean(s?.connected)} label={s?.account_label ?? ""} />
  </div>);
}
