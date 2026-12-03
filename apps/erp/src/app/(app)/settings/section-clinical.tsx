"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@poweros/ui";
import { AlertTriangle, Shield } from "lucide-react";
import { getRxValidationConfig, saveRxValidationConfig } from "@/app/(app)/prescriptions/clinical-actions";
import { L, SectionCard } from "./ui";

type RxValidationConfig = {
  sph_min: number; sph_max: number; sph_step: number;
  cyl_min: number; cyl_max: number; cyl_step: number;
  add_min: number; add_max: number; add_step: number;
  axis_min: number; axis_max: number;
  add_age_warning_age: number;
  expiry_warn_days: number; expiry_expired_days: number;
  approval_status?: string;
  clinician_approved_by?: string | null;
  clinician_approved_at?: string | null;
  effective_from?: string | null;
};

type ClinicalCase = {
  id: string;
  case_key: string;
  title: string;
  description: string;
  status: string;
  clinician_signed_off_at?: string | null;
  signoff_notes?: string | null;
};

const DEFAULTS: RxValidationConfig = {
  sph_min: -20, sph_max: 20, sph_step: 0.25,
  cyl_min: -8, cyl_max: 8, cyl_step: 0.25,
  add_min: 0.25, add_max: 4, add_step: 0.25,
  axis_min: 0, axis_max: 180,
  add_age_warning_age: 37,
  expiry_warn_days: 30,
  expiry_expired_days: 365,
  approval_status: "pending_clinician_signoff",
};

const STATUS_LABELS: Record<string, string> = {
  pending_clinician_signoff: "Pending clinician sign-off",
  clinician_signed_off: "Clinician signed off",
  waived_with_reason: "Waived with reason",
  draft: "Draft",
  clinician_approved: "Clinician approved",
};

export function ClinicalSection({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [cfg, setCfg] = useState<RxValidationConfig>(DEFAULTS);
  const [cases, setCases] = useState<ClinicalCase[]>([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const r = await getRxValidationConfig();
      if (!alive) return;
      if (r.error) {
        toast(r.error, "err");
      } else {
        if (r.config) {
          setCfg({
            sph_min: Number(r.config.sph_min ?? DEFAULTS.sph_min),
            sph_max: Number(r.config.sph_max ?? DEFAULTS.sph_max),
            sph_step: Number(r.config.sph_step ?? DEFAULTS.sph_step),
            cyl_min: Number(r.config.cyl_min ?? DEFAULTS.cyl_min),
            cyl_max: Number(r.config.cyl_max ?? DEFAULTS.cyl_max),
            cyl_step: Number(r.config.cyl_step ?? DEFAULTS.cyl_step),
            add_min: Number(r.config.add_min ?? DEFAULTS.add_min),
            add_max: Number(r.config.add_max ?? DEFAULTS.add_max),
            add_step: Number(r.config.add_step ?? DEFAULTS.add_step),
            axis_min: Number(r.config.axis_min ?? DEFAULTS.axis_min),
            axis_max: Number(r.config.axis_max ?? DEFAULTS.axis_max),
            add_age_warning_age: Number(r.config.add_age_warning_age ?? DEFAULTS.add_age_warning_age),
            expiry_warn_days: Number(r.config.expiry_warn_days ?? DEFAULTS.expiry_warn_days),
            expiry_expired_days: Number(r.config.expiry_expired_days ?? DEFAULTS.expiry_expired_days),
            approval_status: String(r.config.approval_status ?? DEFAULTS.approval_status),
            clinician_approved_by: r.config.clinician_approved_by ?? null,
            clinician_approved_at: r.config.clinician_approved_at ?? null,
            effective_from: r.config.effective_from ?? null,
          });
        }
        setCases((r.cases ?? []) as ClinicalCase[]);
      }
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [toast]);

  function setNum<K extends keyof RxValidationConfig>(key: K, value: string) {
    const n = value === "" ? (DEFAULTS[key] as number) : Number(value);
    setCfg((prev) => ({ ...prev, [key]: Number.isFinite(n) ? n : prev[key] }));
  }

  async function save() {
    setBusy(true);
    const r = await saveRxValidationConfig(cfg);
    setBusy(false);
    if (r.error) return toast(r.error, "err");
    toast(r.ok ?? "Saved");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <SectionCard
        title="Clinical Rx validation"
        icon={Shield}
        footer={canEdit ? (
          <button disabled={busy || loading} onClick={save} className="btn btn-gold">
            {busy ? "Saving…" : "Save clinical validation config"}
          </button>
        ) : <p className="text-xs text-slate-400">Only owners and admins can change these settings.</p>}
      >
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-medium">Clinician sign-off required</p>
              <p className="text-amber-800">These bounds are configurable defaults, not universal clinical bans. They must not be treated as clinician-approved until an external optometrist/clinician signs off. This UI does not fabricate sign-off.</p>
            </div>
          </div>
        </div>

        {loading ? <p className="text-sm text-slate-500">Loading clinical configuration…</p> : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <L t="SPH min"><input type="number" step="0.25" className="field" value={cfg.sph_min} disabled={!canEdit} onChange={(e) => setNum("sph_min", e.target.value)} /></L>
              <L t="SPH max"><input type="number" step="0.25" className="field" value={cfg.sph_max} disabled={!canEdit} onChange={(e) => setNum("sph_max", e.target.value)} /></L>
              <L t="SPH step"><input type="number" step="0.01" min="0.01" className="field" value={cfg.sph_step} disabled={!canEdit} onChange={(e) => setNum("sph_step", e.target.value)} /></L>
              <L t="CYL min"><input type="number" step="0.25" className="field" value={cfg.cyl_min} disabled={!canEdit} onChange={(e) => setNum("cyl_min", e.target.value)} /></L>
              <L t="CYL max"><input type="number" step="0.25" className="field" value={cfg.cyl_max} disabled={!canEdit} onChange={(e) => setNum("cyl_max", e.target.value)} /></L>
              <L t="CYL step"><input type="number" step="0.01" min="0.01" className="field" value={cfg.cyl_step} disabled={!canEdit} onChange={(e) => setNum("cyl_step", e.target.value)} /></L>
              <L t="ADD min"><input type="number" step="0.25" className="field" value={cfg.add_min} disabled={!canEdit} onChange={(e) => setNum("add_min", e.target.value)} /></L>
              <L t="ADD max"><input type="number" step="0.25" className="field" value={cfg.add_max} disabled={!canEdit} onChange={(e) => setNum("add_max", e.target.value)} /></L>
              <L t="ADD step"><input type="number" step="0.01" min="0.01" className="field" value={cfg.add_step} disabled={!canEdit} onChange={(e) => setNum("add_step", e.target.value)} /></L>
              <L t="Axis min"><input type="number" min="0" max="180" className="field" value={cfg.axis_min} disabled={!canEdit} onChange={(e) => setNum("axis_min", e.target.value)} /></L>
              <L t="Axis max"><input type="number" min="0" max="180" className="field" value={cfg.axis_max} disabled={!canEdit} onChange={(e) => setNum("axis_max", e.target.value)} /></L>
              <L t="ADD age warning" hint="Warn when ADD is present under this age."><input type="number" min="0" max="120" className="field" value={cfg.add_age_warning_age} disabled={!canEdit} onChange={(e) => setNum("add_age_warning_age", e.target.value)} /></L>
              <L t="Expiry warning (days)" hint="Warn when prescription expires within this window."><input type="number" min="0" className="field" value={cfg.expiry_warn_days} disabled={!canEdit} onChange={(e) => setNum("expiry_warn_days", e.target.value)} /></L>
              <L t="Expiry expired (days)" hint="Policy window; reconcile with clinical policy before release."><input type="number" min="0" className="field" value={cfg.expiry_expired_days} disabled={!canEdit} onChange={(e) => setNum("expiry_expired_days", e.target.value)} /></L>
            </div>
            <p className="text-xs text-slate-500">
              Approval status: <span className="font-medium">{STATUS_LABELS[cfg.approval_status ?? "pending_clinician_signoff"] ?? cfg.approval_status}</span>. Saving creates a new config record marked pending clinician sign-off.
            </p>
          </>
        )}
      </SectionCard>

      <SectionCard title="Clinical validation cases (CLN-030)" icon={Shield}>
        <p className="text-sm text-slate-600">Required clinical validation scenarios before production clinical use. Statuses are seeded as pending and cannot be fabricated by this UI.</p>
        <div className="space-y-2">
          {cases.length === 0 && !loading && <p className="text-sm text-slate-500">No clinical validation cases found. Apply the Rx migration to seed them.</p>}
          {cases.map((c) => (
            <div key={c.id} className="rounded-xl border border-slate-100 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-sm">{c.title}</p>
                <span className={`rounded-full px-2 py-0.5 text-xs ${c.status === "clinician_signed_off" ? "bg-emerald-100 text-emerald-800" : c.status === "waived_with_reason" ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800"}`}>
                  {STATUS_LABELS[c.status] ?? c.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">{c.description}</p>
              {c.signoff_notes && <p className="mt-1 text-xs text-slate-500">Notes: {c.signoff_notes}</p>}
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}