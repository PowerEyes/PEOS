"use client";
import { useState, useTransition } from "react";
import { mergeCrmLeads } from "../actions";
import { LeadRow } from "./lead-row";

type Staff = { user_id: string | null; email: string };

export function LeadList({ leads, staff }: { leads: any[]; staff: Staff[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  const toggle = (id: string) => {
    setMessage("");
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  };

  const merge = () =>
    start(async () => {
      setMessage("");
      if (selected.length < 2) {
        setMessage("Select a lead to keep and at least one duplicate.");
        return;
      }
      const [survivorId, ...duplicates] = selected;
      const result = await mergeCrmLeads(survivorId, duplicates);
      setMessage(result.error ?? result.ok ?? "");
      if (!result.error) setSelected([]);
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-sm">
        <span className={selected.length ? "text-gold-300" : "text-slate-400"}>
          {selected.length
            ? `${selected.length} selected (first is kept)`
            : "Select leads to merge duplicates"}
        </span>
        <button
          type="button"
          onClick={merge}
          disabled={pending || selected.length < 2}
          className="rounded-lg border border-gold-500 px-3 py-1 text-gold-300 disabled:opacity-40"
        >
          {pending ? "Merging…" : "Merge selected"}
        </button>
        {selected.length > 0 && (
          <button
            type="button"
            onClick={() => setSelected([])}
            className="text-slate-400 underline"
          >
            Clear
          </button>
        )}
        {message && <span role="status">{message}</span>}
      </div>
      <ul className="space-y-3">
        {leads.map((lead) => (
          <LeadRow
            key={lead.id}
            lead={lead}
            staff={staff}
            selected={selected.includes(lead.id)}
            onToggle={() => toggle(lead.id)}
          />
        ))}
      </ul>
    </div>
  );
}
