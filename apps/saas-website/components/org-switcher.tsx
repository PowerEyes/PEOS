"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function OrgSwitcher({
  organisations,
  activeId,
}: {
  organisations: Array<{ id: string; name?: string | null }>;
  activeId: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (organisations.length < 2) return null;

  async function change(orgId: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/switch-org", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Could not switch organisation");
      }
      router.refresh();
    } catch (err: any) {
      setError(err?.message || "Could not switch organisation");
    } finally {
      setBusy(false);
    }
  }

  return (
    <label className="block text-xs text-slate-500">
      Organisation
      <select
        aria-label="Active organisation"
        className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm text-navy-900"
        value={activeId ?? ""}
        disabled={busy}
        onChange={(event) => change(event.target.value)}
      >
        {organisations.map((org) => (
          <option key={org.id} value={org.id}>{org.name || "Unnamed organisation"}</option>
        ))}
      </select>
      {error && <span className="mt-1 block text-xs text-rose-600" role="alert">{error}</span>}
    </label>
  );
}
