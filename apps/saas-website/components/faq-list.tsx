"use client";

import { useMemo, useState } from "react";
import type { Faq } from "@/lib/faq";

export function FaqList({ faqs }: { faqs: Faq[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(faqs[0]?.question ?? null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return faqs;
    return faqs.filter((faq) =>
      `${faq.category} ${faq.question} ${faq.answer}`.toLowerCase().includes(needle)
    );
  }, [faqs, query]);

  return (
    <div>
      <label className="mb-4 block text-sm font-medium text-slate-700" htmlFor="faq-search">
        Search answers
        <input
          id="faq-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search billing, branches, security…"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          autoComplete="off"
        />
      </label>
      <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filtered.map((faq) => {
          const isOpen = open === faq.question;
          return (
            <div key={faq.question}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : faq.question)}
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-navy-900 hover:bg-slate-50"
              >
                <span>{faq.question}</span>
                <span aria-hidden="true" className="text-slate-400">{isOpen ? "−" : "+"}</span>
              </button>
              {isOpen && (
                <div className="px-5 pb-5 text-sm leading-6 text-slate-600">
                  <p className="mb-1 text-[11px] uppercase tracking-wide text-gold-700">{faq.category}</p>
                  {faq.answer}
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <p className="px-5 py-6 text-sm text-slate-500">
            No answers matched. Try a different term or contact support.
          </p>
        )}
      </div>
    </div>
  );
}
