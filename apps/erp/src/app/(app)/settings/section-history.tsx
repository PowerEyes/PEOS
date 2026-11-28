"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, RotateCcw } from "lucide-react";
import { rollbackSettingChange } from "@/app/(app)/settings-actions";
import { SectionCard } from "./ui";
import { formatSettingValue, type SettingHistoryRow } from "./governance";

function when(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-IN");
}

export function ChangeHistorySection({
  rows,
  canEdit,
}: {
  rows: SettingHistoryRow[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [, start] = useTransition();

  function rollback(row: SettingHistoryRow) {
    setMessage(null);
    setBusyId(row.id);
    start(async () => {
      const result = await rollbackSettingChange(row.id);
      setBusyId(null);
      setMessage(result.error ?? result.ok ?? null);
      if (!result.error) router.refresh();
    });
  }

  return (
    <SectionCard title="Settings change history" icon={History}>
      <p className="mb-3 text-xs text-slate-500">
        Audited changes to organisation details, branches, settings, approvals and message templates.
        Secret values are always shown as <code>[redacted]</code>.
      </p>
      {message && <p className="text-xs text-navy-700" role="status">{message}</p>}
      {!rows.length ? (
        <p className="py-6 text-center text-sm text-slate-500">No settings changes recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-sm">
            <thead>
              <tr className="border-b text-xs text-slate-500">
                <th className="p-2">When</th>
                <th className="p-2">Area</th>
                <th className="p-2">Setting</th>
                <th className="p-2">Old → New</th>
                <th className="p-2">Actor</th>
                <th className="p-2">Reason / source</th>
                <th className="p-2">Effective</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b align-top last:border-0">
                  <td className="whitespace-nowrap p-2">{when(row.at)}</td>
                  <td className="p-2">{row.area}</td>
                  <td className="p-2 font-mono text-xs">{row.key || row.action}</td>
                  <td className="max-w-[320px] p-2">
                    <span className="break-words font-mono text-xs text-slate-500">
                      {formatSettingValue(row.oldValue)}
                    </span>
                    <span className="mx-1 text-slate-400">→</span>
                    <span className="break-words font-mono text-xs text-slate-800">
                      {formatSettingValue(row.newValue)}
                    </span>
                  </td>
                  <td className="p-2">{row.actor}</td>
                  <td className="p-2 text-xs text-slate-500">
                    {row.reason ?? "—"}
                    {row.source && <span className="ml-1 text-slate-400">· {row.source}</span>}
                  </td>
                  <td className="whitespace-nowrap p-2 text-xs">{when(row.effectiveAt)}</td>
                  <td className="p-2">
                    {canEdit && row.canRollback && (
                      <button
                        type="button"
                        disabled={busyId === row.id}
                        onClick={() => rollback(row)}
                        className="inline-flex items-center gap-1 text-xs text-navy-700 underline disabled:opacity-50"
                        title="Restore the previous value recorded for this change"
                      >
                        <RotateCcw size={13} />
                        {busyId === row.id ? "Restoring…" : "Rollback"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}
