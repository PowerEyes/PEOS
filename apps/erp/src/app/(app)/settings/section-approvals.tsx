"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList } from "lucide-react";
import {
  approveSettingChange,
  rejectSettingChange,
} from "@/app/(app)/settings-actions";
import { SectionCard } from "./ui";
import { formatSettingValue, type SettingRequestRow } from "./governance";

function when(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-IN");
}

export function ApprovalQueueSection({
  rows,
  canEdit,
  isOwner,
}: {
  rows: SettingRequestRow[];
  canEdit: boolean;
  isOwner: boolean;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [, start] = useTransition();

  function decide(row: SettingRequestRow, approve: boolean) {
    setMessage(null);
    setBusyId(row.id);
    start(async () => {
      const result = approve
        ? await approveSettingChange(row.id)
        : await rejectSettingChange(row.id);
      setBusyId(null);
      setMessage(result.error ?? result.ok ?? null);
      if (!result.error) router.refresh();
    });
  }

  return (
    <SectionCard title="Approval queue" icon={ClipboardList}>
      <p className="text-xs text-slate-500">
        Changes to approval-required settings are held here until an owner decides. Proposed values are
        redacted when the setting is a secret, and the requested effective time is recorded on the decision.
      </p>
      {message && <p className="text-xs text-navy-700" role="status">{message}</p>}
      {!rows.length ? (
        <p className="py-6 text-center text-sm text-slate-500">No pending change requests.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead>
              <tr className="border-b text-xs text-slate-500">
                <th className="p-2">Requested</th>
                <th className="p-2">Setting</th>
                <th className="p-2">Proposed value</th>
                <th className="p-2">Requested by</th>
                <th className="p-2">Reason / source</th>
                <th className="p-2">Effective</th>
                <th className="p-2">Status</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b align-top last:border-0">
                  <td className="whitespace-nowrap p-2">{when(row.createdAt)}</td>
                  <td className="p-2">
                    <div>{row.label}</div>
                    <div className="font-mono text-xs text-slate-400">{row.key}</div>
                  </td>
                  <td className="max-w-[260px] break-words p-2 font-mono text-xs">
                    {formatSettingValue(row.proposedValue)}
                  </td>
                  <td className="p-2">{row.actor}</td>
                  <td className="p-2 text-xs text-slate-500">
                    {row.reason ?? "—"}
                    {row.source && <span className="ml-1 text-slate-400">· {row.source}</span>}
                  </td>
                  <td className="whitespace-nowrap p-2 text-xs">{when(row.effectiveAt)}</td>
                  <td className="p-2 text-xs capitalize">{row.status}</td>
                  <td className="p-2">
                    {canEdit && (
                      <div className="flex gap-2 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busyId === row.id || (row.key.startsWith("module.") && !isOwner)}
                          onClick={() => decide(row, true)}
                          className="text-xs text-emerald-700 underline disabled:opacity-40"
                        >
                          {busyId === row.id ? "Working…" : "Approve"}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === row.id}
                          onClick={() => decide(row, false)}
                          className="text-xs text-rose-700 underline disabled:opacity-40"
                        >
                          Reject
                        </button>
                      </div>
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
