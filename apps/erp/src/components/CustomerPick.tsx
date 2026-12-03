"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export type PickedCustomer = { id: string; full_name: string; phone: string; vision_id: string | null };

/** Type-ahead customer search (name / phone / Vision ID). RLS limits results to the signed-in user's scope. */
export function CustomerPick({ value, onChange }: { value: PickedCustomer | null; onChange: (c: PickedCustomer | null) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<PickedCustomer[]>([]);
  useEffect(() => {
    const term = q.trim().replace(/[%,()]/g, "");
    if (term.length < 2) { setRows([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabaseBrowser().from("customers").select("id, full_name, phone, vision_id")
        .or(`full_name.ilike.%${term}%,phone.ilike.%${term}%,vision_id.ilike.%${term}%`).limit(8);
      setRows((data ?? []) as PickedCustomer[]);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  if (value) return (
    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
      <span><b>{value.full_name}</b> · {value.phone}{value.vision_id ? ` · ${value.vision_id}` : ""}</span>
      <button type="button" onClick={() => onChange(null)} className="text-xs text-slate-500 underline">Change</button>
    </div>
  );
  return (
    <div className="relative">
      <input className="field" placeholder="Search customer by name, phone or Vision ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customer" />
      {rows.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-pop">
          {rows.map((r) => <li key={r.id}><button type="button" onClick={() => { onChange(r); setQ(""); setRows([]); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">{r.full_name} <span className="text-slate-500">· {r.phone}{r.vision_id ? ` · ${r.vision_id}` : ""}</span></button></li>)}
        </ul>
      )}
    </div>
  );
}
