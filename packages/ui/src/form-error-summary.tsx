"use client";

import { AlertCircle } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import type { FieldErrors } from "./form-errors";

type Props = {
  fieldErrors?: FieldErrors;
  formError?: string;
  title?: string;
  /** Human-readable labels keyed by field name. Falls back to the field name. */
  labels?: Record<string, string>;
  /** DOM ids keyed by field name. Falls back to the field name. */
  fieldIds?: Record<string, string>;
  className?: string;
  autoFocus?: boolean;
};

/**
 * Accessible error summary for server-action forms. It receives focus when
 * errors appear and every field link moves focus to the offending control.
 */
export function FormErrorSummary({
  fieldErrors,
  formError,
  title = "Please fix the following:",
  labels,
  fieldIds,
  className = "",
  autoFocus = true,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const entries = useMemo(
    () => Object.entries(fieldErrors ?? {}).filter(([, message]) => Boolean(message)),
    [fieldErrors],
  );
  const count = entries.length + (formError ? 1 : 0);
  const signature = useMemo(
    () => `${formError ?? ""}|${entries.map(([field, message]) => `${field}:${message}`).join("|")}`,
    [formError, entries],
  );

  useEffect(() => {
    if (autoFocus && count > 0) ref.current?.focus();
  }, [autoFocus, count, signature]);

  if (!count) return null;

  const focusField = (id: string) => (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const control = document.getElementById(id);
    if (!control) return;
    control.scrollIntoView({ block: "center" });
    control.focus();
  };

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      className={`rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${className}`}
    >
      <div className="flex gap-2.5">
        <AlertCircle size={17} className="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold">{title}</p>
          <ul className="mt-1.5 space-y-1 text-xs leading-5 text-rose-800">
            {formError && <li>{formError}</li>}
            {entries.map(([field, message]) => {
              const id = fieldIds?.[field] ?? field;
              return (
                <li key={field}>
                  <a href={`#${id}`} onClick={focusField(id)} className="underline underline-offset-2">
                    {labels?.[field] ?? field}: {message}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
