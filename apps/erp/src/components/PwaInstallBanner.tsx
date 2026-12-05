"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "poweros_erp_pwa_dismissed";

export function PwaInstallBanner() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;
    if (standalone || localStorage.getItem(DISMISS_KEY) === "1") return;
    setDismissed(false);

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (dismissed || !deferred) return null;

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch {}
  };

  const install = async () => {
    await deferred.prompt();
    const res = await deferred.userChoice;
    if (res.outcome === "accepted") setDeferred(null);
    dismiss();
  };

  return (
    <div className="fixed bottom-4 right-4 z-40 max-w-xs rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl print:hidden">
      <div className="flex items-start gap-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-navy-900 text-white">
          <Download size={16} />
        </div>
        <div className="flex-1 text-xs">
          <p className="font-bold text-navy-900">Install PowerOS ERP</p>
          <p className="mt-0.5 text-slate-500">Install as a desktop/tablet app with offline queue &amp; push alerts.</p>
          <button
            type="button"
            onClick={() => void install()}
            className="mt-2 rounded-full bg-navy-900 px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-navy-800"
          >
            Install App
          </button>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install prompt"
          className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
