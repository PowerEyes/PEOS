"use client";
import { useConfirm } from "@poweros/ui";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
// Runs a server action and shows its error inline. `action` is a bound server action.
export function ActBtn({ action, label, tone = "primary", confirm }: { action: () => Promise<{ error?: string; ok?: string }>; label: string; tone?: "primary" | "ghost"; confirm?: string }) {
  const [e, setE] = useState(""), [p, start] = useTransition(), r = useRouter();
  const ask = useConfirm();
  const run = async () => {
    if (confirm && !(await ask({ title: "Are you sure?", description: confirm, confirmLabel: "Continue", tone: "danger" }))) return;
    start(async () => {
      const x = await action();
      setE(x.error ?? "");
      if (!x.error) r.refresh();
    });
  };
  return (<span className="inline-flex flex-col items-end"><button disabled={p} className={`btn btn-${tone} text-xs`}
    onClick={() => void run()}>{p ? "…" : label}</button>
    {e && <span role="alert" className="mt-0.5 max-w-[14rem] text-right text-[11px] text-rose-600">{e}</span>}</span>);
}
