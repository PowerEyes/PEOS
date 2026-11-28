"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import {
  diffSettings,
  exportSettings,
  importSettings,
} from "@/app/(app)/settings-actions";
import { L, SectionCard } from "./ui";
import { formatSettingValue, type SettingDiffRow } from "./governance";

const DIFF_LABEL: Record<SettingDiffRow["status"], string> = {
  added: "Add",
  changed: "Change",
  unchanged: "No change",
  invalid: "Invalid",
  secret: "Secret · skipped",
  unknown: "Unknown key · fail-open",
};

export function ImportExportSection({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("{\n  \"tax.invoice_footer\": \"Thank you!\"\n}");
  const [diff, setDiff] = useState<SettingDiffRow[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, start] = useTransition();

  function run(kind: "export" | "preview" | "apply") {
    setMessage(null);
    setBusy(true);
    start(async () => {
      try {
        if (kind === "export") {
          const result = await exportSettings();
          if (result.error) {
            setMessage(result.error);
          } else {
            const payload = JSON.stringify(
              { exportedAt: result.exportedAt, values: result.values ?? {}, redacted: result.redacted ?? [] },
              null,
              2,
            );
            const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = `poweros-settings-${new Date().toISOString().slice(0, 10)}.json`;
            anchor.click();
            URL.revokeObjectURL(url);
            setMessage(
              `Exported ${Object.keys(result.values ?? {}).length} non-secret settings. ${result.redacted?.length ?? 0} secret settings were excluded.`,
            );
          }
        } else if (kind === "preview") {
          const result = await diffSettings({ values: text });
          setDiff(result.diff ?? []);
          setMessage(result.error ?? "Preview only — nothing was applied.");
        } else {
          const result = await importSettings({ values: text, dryRun: false, reason: "Applied from settings import" });
          setDiff(result.diff ?? []);
          setMessage(result.error ?? result.ok ?? null);
          if (!result.error) router.refresh();
        }
      } catch {
        setMessage("The import could not be completed.");
      } finally {
        setBusy(false);
      }
    });
  }

  return (
    <div className="space-y-6">
      <SectionCard title="Export settings" icon={ArrowLeftRight}>
        <p className="text-sm text-slate-500">
          Download non-secret values as JSON. Secret settings are excluded entirely (not masked values),
          so the file is safe to store with a backup.
        </p>
        <button type="button" disabled={busy} onClick={() => run("export")} className="btn btn-outline">
          {busy ? "Working…" : "Download redacted export"}
        </button>
        {message && <p className="text-xs text-navy-700" role="status">{message}</p>}
      </SectionCard>

      <SectionCard title="Import settings" icon={ArrowLeftRight}>
        <p className="text-sm text-slate-500">
          Paste an export or a JSON object keyed by canonical setting key. Preview the diff before
          applying. Approval-required keys become change requests instead of direct writes.
        </p>
        <L t="Settings JSON" hint="Only non-secret keys are applied. Invalid values are skipped.">
          <textarea
            className="field w-full font-mono text-xs"
            rows={8}
            value={text}
            onChange={(event) => setText(event.target.value)}
            spellCheck={false}
          />
        </L>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => run("preview")} className="btn btn-outline">
            Preview diff
          </button>
          <button type="button" disabled={busy || !canEdit} onClick={() => run("apply")} className="btn btn-primary">
            Apply after preview
          </button>
        </div>
        {diff && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-slate-500">
                  <th className="p-2">Setting</th>
                  <th className="p-2">Result</th>
                  <th className="p-2">Current</th>
                  <th className="p-2">Proposed</th>
                  <th className="p-2">Detail</th>
                </tr>
              </thead>
              <tbody>
                {diff.map((row) => (
                  <tr key={row.key} className="border-b align-top last:border-0">
                    <td className="p-2">
                      <div>{row.label}</div>
                      <div className="font-mono text-xs text-slate-400">{row.key}</div>
                    </td>
                    <td className="p-2 text-xs">{DIFF_LABEL[row.status]}</td>
                    <td className="max-w-[240px] break-words p-2 font-mono text-xs text-slate-500">
                      {formatSettingValue(row.oldValue)}
                    </td>
                    <td className="max-w-[240px] break-words p-2 font-mono text-xs">
                      {formatSettingValue(row.newValue)}
                    </td>
                    <td className="p-2 text-xs text-rose-700">{row.message ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
