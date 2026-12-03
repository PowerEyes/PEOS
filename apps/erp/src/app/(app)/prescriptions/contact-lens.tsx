"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Drawer, Pill, useToast } from "@poweros/ui";
import { Contact, Plus, Search } from "lucide-react";
import { createContactLensPrescription } from "./actions";

type Cust = { id: string; full_name: string; phone: string; vision_id: string };
type ClRow = any;

const FIT = ["trial", "fit_confirmed", "review_required", "not_fit", "unknown"] as const;

function emptyEye() {
  return { sph: null as number | null, cyl: null as number | null, axis: null as number | null, brand: "", design: "", material: "", bc: null as number | null, dia: null as number | null, modality: "", fit_status: "unknown" as typeof FIT[number] | null, valid_till: "", review_date: "", practitioner: "", notes: "" };
}

export function ContactLensPanel({ customers, rows }: { customers: Cust[]; rows: ClRow[] }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [meta, setMeta] = useState({ practitioner: "", examined_by: "", rx_date: new Date().toISOString().slice(0, 10), valid_till: "", review_date: "", fit_status: "unknown" as typeof FIT[number], modality: "", remarks: "", source: "manual" as "manual" | "ocr" | "external" | "exam" });
  const [od, setOd] = useState(emptyEye());
  const [os, setOs] = useState(emptyEye());

  const filtered = useMemo(() => {
    const needle = q.toLowerCase();
    return rows.filter((r) => `${r.customers?.full_name ?? ""} ${r.customers?.phone ?? ""} ${r.rx_code ?? ""}`.toLowerCase().includes(needle));
  }, [rows, q]);

  function num(v: string) { if (v === "" || v == null) return null; const n = Number(v); return Number.isFinite(n) ? n : null; }

  async function save() {
    if (!customerId) return toast("Choose a customer", "err");
    setBusy(true);
    const r = await createContactLensPrescription({
      customer_id: customerId,
      source: meta.source,
      practitioner: meta.practitioner || null,
      examined_by: meta.examined_by || null,
      rx_date: meta.rx_date,
      valid_till: meta.valid_till || null,
      review_date: meta.review_date || null,
      fit_status: meta.fit_status,
      modality: meta.modality || null,
      remarks: meta.remarks || null,
      od: { ...od, sph: od.sph, cyl: od.cyl, axis: od.axis, bc: od.bc, dia: od.dia, valid_till: od.valid_till || null, review_date: od.review_date || null },
      os: { ...os, sph: os.sph, cyl: os.cyl, axis: os.axis, bc: os.bc, dia: os.dia, valid_till: os.valid_till || null, review_date: os.review_date || null },
    });
    setBusy(false);
    if (r.error) return toast(r.error, "err");
    toast(r.ok ?? "Contact lens prescription saved");
    setOpen(false);
    setCustomerId(""); setOd(emptyEye()); setOs(emptyEye());
    router.refresh();
  }

  function EyeFields({ side, value, onChange }: { side: "OD" | "OS"; value: ReturnType<typeof emptyEye>; onChange: (v: ReturnType<typeof emptyEye>) => void }) {
    const set = (k: string, v: any) => onChange({ ...value, [k]: v });
    return (
      <div className={`rounded-2xl border p-3 ${side === "OD" ? "border-blue-200 bg-blue-50/40" : "border-orange-200 bg-orange-50/40"}`}>
        <p className={`mb-2 font-semibold ${side === "OD" ? "text-blue-700" : "text-orange-600"}`}>{side === "OD" ? "Right eye (OD)" : "Left eye (OS)"}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label className="block"><span className="mb-1 block text-xs text-slate-500">SPH</span><input type="number" step="0.25" className="field" value={value.sph ?? ""} onChange={(e) => set("sph", num(e.target.value))} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">CYL</span><input type="number" step="0.25" className="field" value={value.cyl ?? ""} onChange={(e) => set("cyl", num(e.target.value))} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">AXIS</span><input type="number" min="0" max="180" className="field" value={value.axis ?? ""} onChange={(e) => set("axis", num(e.target.value))} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">BC</span><input type="number" step="0.1" className="field" value={value.bc ?? ""} onChange={(e) => set("bc", num(e.target.value))} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">DIA</span><input type="number" step="0.1" className="field" value={value.dia ?? ""} onChange={(e) => set("dia", num(e.target.value))} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Modality</span><input className="field" value={value.modality} onChange={(e) => set("modality", e.target.value)} placeholder="Daily / Monthly" /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Brand</span><input className="field" value={value.brand} onChange={(e) => set("brand", e.target.value)} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Design</span><input className="field" value={value.design} onChange={(e) => set("design", e.target.value)} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Material</span><input className="field" value={value.material} onChange={(e) => set("material", e.target.value)} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Fit status</span>
            <select className="field" value={value.fit_status ?? "unknown"} onChange={(e) => set("fit_status", e.target.value)}>
              {FIT.map((f) => <option key={f} value={f}>{f.replace(/_/g, " ")}</option>)}
            </select>
          </label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Valid till</span><input type="date" className="field" value={value.valid_till} onChange={(e) => set("valid_till", e.target.value)} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Review date</span><input type="date" className="field" value={value.review_date} onChange={(e) => set("review_date", e.target.value)} /></label>
        </div>
        <label className="mt-2 block"><span className="mb-1 block text-xs text-slate-500">Practitioner / notes</span><input className="field" value={value.practitioner} onChange={(e) => set("practitioner", e.target.value)} placeholder="Practitioner" /></label>
        <textarea className="field mt-2" rows={2} value={value.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Notes" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-3.5 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} className="field pl-9" placeholder="Search contact lens prescriptions" />
        </div>
        <button onClick={() => setOpen(true)} className="btn btn-primary"><Plus size={16} />New CL Rx</button>
      </div>

      {filtered.length === 0 ? (
        <div className="card p-8 text-center text-slate-500"><Contact className="mx-auto mb-2" />No contact lens prescriptions yet.</div>
      ) : (
        <div className="card divide-y divide-slate-100 overflow-hidden">
          {filtered.map((r) => (
            <div key={r.id} className="px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{r.customers?.full_name ?? "Customer"}</span>
                <span className="text-slate-500">{r.rx_code ?? r.id.slice(0, 8)}</span>
                <Pill tone={r.status === "verified" ? "green" : r.status === "rejected" ? "red" : "gold"}>{String(r.status || "draft").replace(/_/g, " ")}</Pill>
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {r.rx_date ? new Date(r.rx_date).toLocaleDateString("en-IN") : ""} | {r.modality || "Modality -"} | Fit: {String(r.fit_status || "unknown").replace(/_/g, " ")}
              </div>
            </div>
          ))}
        </div>
      )}

      <Drawer open={open} onClose={() => setOpen(false)} title="New contact lens prescription" subtitle="Capture CL-specific parameters separately from spectacle Rx.">
        <div className="space-y-4">
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Customer *</span>
            <select className="field" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">Choose customer</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} — {c.vision_id || c.phone}</option>)}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-xs text-slate-500">Practitioner</span><input className="field" value={meta.practitioner} onChange={(e) => setMeta({ ...meta, practitioner: e.target.value })} /></label>
            <label className="block"><span className="mb-1 block text-xs text-slate-500">Examined by</span><input className="field" value={meta.examined_by} onChange={(e) => setMeta({ ...meta, examined_by: e.target.value })} /></label>
            <label className="block"><span className="mb-1 block text-xs text-slate-500">Rx date</span><input type="date" className="field" value={meta.rx_date} onChange={(e) => setMeta({ ...meta, rx_date: e.target.value })} /></label>
            <label className="block"><span className="mb-1 block text-xs text-slate-500">Valid till</span><input type="date" className="field" value={meta.valid_till} onChange={(e) => setMeta({ ...meta, valid_till: e.target.value })} /></label>
            <label className="block"><span className="mb-1 block text-xs text-slate-500">Review date</span><input type="date" className="field" value={meta.review_date} onChange={(e) => setMeta({ ...meta, review_date: e.target.value })} /></label>
            <label className="block"><span className="mb-1 block text-xs text-slate-500">Modality</span><input className="field" value={meta.modality} onChange={(e) => setMeta({ ...meta, modality: e.target.value })} placeholder="Daily / Monthly / Yearly" /></label>
            <label className="block"><span className="mb-1 block text-xs text-slate-500">Fit status</span>
              <select className="field" value={meta.fit_status} onChange={(e) => setMeta({ ...meta, fit_status: e.target.value as any })}>{FIT.map((f) => <option key={f} value={f}>{f.replace(/_/g, " ")}</option>)}</select>
            </label>
            <label className="block"><span className="mb-1 block text-xs text-slate-500">Source</span>
              <select className="field" value={meta.source} onChange={(e) => setMeta({ ...meta, source: e.target.value as any })}><option value="manual">Manual</option><option value="ocr">OCR</option><option value="external">External</option><option value="exam">Exam</option></select>
            </label>
          </div>
          <EyeFields side="OD" value={od} onChange={setOd} />
          <EyeFields side="OS" value={os} onChange={setOs} />
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Remarks</span><textarea className="field" rows={2} value={meta.remarks} onChange={(e) => setMeta({ ...meta, remarks: e.target.value })} /></label>
          <div className="flex justify-end gap-2">
            <button onClick={() => setOpen(false)} className="btn btn-ghost">Cancel</button>
            <button disabled={busy} onClick={save} className="btn btn-gold">{busy ? "Saving…" : "Save contact lens Rx"}</button>
          </div>
        </div>
      </Drawer>
    </div>
  );
}