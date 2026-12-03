"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

/** Essential cookies only today. If analytics/marketing scripts are added later, load them only after "Accept". */
export function CookieNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => { try { setShow(localStorage.getItem("cookie-notice") !== "1"); } catch { setShow(true); } }, []);
  if (!show) return null;
  const ok = () => { try { localStorage.setItem("cookie-notice", "1"); } catch {} setShow(false); };
  return (
    <div role="region" aria-label="Cookie notice" className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-4 shadow-pop">
      <p className="text-sm text-slate-700">We use only essential cookies to keep you signed in and secure. See our <Link href="/privacy" className="underline">privacy policy</Link>.</p>
      <button onClick={ok} className="mt-3 min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white hover:bg-navy-700">Got it</button>
    </div>
  );
}
