"use client";

import { useEffect, useState } from "react";
import { useToast, Pill } from "@poweros/ui";
import { History, Plus } from "lucide-react";
import { createSpectacleVersionSnapshot, listSpectacleVersions } from "./actions";

type Props = { prescriptionId: string; canReview: boolean };

const STATUS_TONE: Record<string, "green" | "gold" | "red" | "grey"> = {
  verified: "green",
  awaiting_verification: "gold",
  draft: "grey",
  rejected: "red",
  superseded: "grey",
};

function fmt(n: unknown) {
  if (n == null || n === "") return "-";
  const num = Number(n);
  if (!Number.isFinite(num)) return String(n);
  return `${num >= 0 ? "+" : ""}${num.toFixed(2)}`;
}

export function VersionHistoryPanel({ prescriptionId, canReview }: Props) {
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    const r = await listSpectacleVersions(prescriptionId);
    setLoading(false);
    if (r.error) return toast(r.error, "err");
    setRows(r.rows ?? []);
  }

  useEffect(() => { void load(); }, [prescriptionId]);

  async function snapshot() {
    setBusy(true);
    const r = await createSpectacleVersionSnapshot({ prescription_id: prescriptionId, status: "draft" });
    setBusy(false);
    if (r.error) return toast(r.error, "err");
    toast(r.ok ?? "Version created");
    await load();
  }

  return (
    <div className="rounded-2xl border border-slate-200 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-700"><History size={16} />Version history</div>
        {canReview && (
          <button disabled={busy} onClick={snapshot} className="btn btn-ghost !py-1.5 text-xs">
            <Plus size={14} />{busy ? "Creating…" : "Create snapshot"}
          </button>
        )}
      </div>
      <p className="mb-3 text-xs text-slate-500">Verified versions are immutable. This panel does not fabricate clinician sign-off; verification requires an approved clinician workflow.</p>
      {loading ? <p className="text-sm text-slate-500">Loading versions…</p> : rows.length === 0 ? (
        <p className="text-sm text-slate-500">No version snapshots yet.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((v) => (
            <div key={v.id} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">v{v.version_no}</span>
                <Pill tone={STATUS_TONE[v.status] ?? "grey"}>{String(v.status || "draft").replace(/_/g, " ")}</Pill>
                <span className="text-xs text-slate-500">{v.created_at ? new Date(v.created_at).toLocaleString("en-IN") : ""}</span>
                {v.verified_at && <span className="text-xs text-emerald-700">Verified {new Date(v.verified_at).toLocaleString("en-IN")}</span>}
              </div>
              <div className="mt-2 grid gap-1 text-xs text-slate-600 sm:grid-cols-2">
                <div>OD: {fmt(v.od_sph)} / {fmt(v.od_cyl)} × {v.od_axis ?? "-"} ADD {fmt(v.od_add)}</div>
                <div>OS: {fmt(v.os_sph)} / {fmt(v.os_cyl)} × {v.os_axis ?? "-"} ADD {fmt(v.os_add)}</div>
              </div>
              <div className="mt-1 text-xs text-slate-500">
                PD far {v.pd_far ?? "-"} | near {v.pd_near ?? "-"} {v.verifier_credentials ? `| Verifier: ${v.verifier_credentials}` : ""}
              </div>
              {v.verification_reason && <p className="mt-1 text-xs text-slate-500">Reason: {v.verification_reason}</p>}
              {v.rejection_reason && <p className="mt-1 text-xs text-rose-600">Rejection: {v.rejection_reason}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}