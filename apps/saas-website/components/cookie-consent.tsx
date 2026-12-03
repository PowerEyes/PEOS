"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const CONSENT_KEY = "poweros_cookie_consent";
const choices = ["all", "essential"] as const;
type Choice = (typeof choices)[number];

export default function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem(CONSENT_KEY);
    if (!saved) setVisible(true);
  }, []);

  function choose(value: Choice) {
    window.localStorage.setItem(CONSENT_KEY, value);
    document.cookie = `${CONSENT_KEY}=${value}; path=/; max-age=31536000; samesite=lax`;
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 border-t border-slate-200 bg-white p-4 shadow-pop">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 text-sm text-slate-700 sm:flex-row sm:items-center sm:justify-between">
        <p>
          We use essential cookies to keep you signed in and, with your permission, analytics to improve PowerOS. Read our{" "}
          <Link href="/legal/privacy" className="underline">Privacy Policy</Link>.
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            onClick={() => choose("essential")}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
          >
            Essential only
          </button>
          <button
            onClick={() => choose("all")}
            className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Accept all
          </button>
        </div>
      </div>
    </div>
  );
}
