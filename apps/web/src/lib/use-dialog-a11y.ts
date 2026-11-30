"use client";
import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Only the topmost open overlay reacts to Escape/Tab and owns the scroll lock. */
const stack: symbol[] = [];

/**
 * Escape-to-close, Tab focus trap, focus restoration and body scroll lock for
 * the storefront's custom dialogs/drawers/sheets.
 */
export function useDialogA11y(
  open: boolean,
  onClose: () => void,
  dialogRef: RefObject<HTMLElement>,
) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  const idRef = useRef<symbol | null>(null);
  if (!idRef.current) idRef.current = Symbol("storefront-dialog");

  useEffect(() => {
    if (!open) return;
    const id = idRef.current!;
    stack.push(id);
    const isTop = () => stack[stack.length - 1] === id;
    const dialog = dialogRef.current;
    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    const previousPadding = document.body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = "hidden";
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;

    const focusables = () =>
      Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
        .filter((el) => el.getClientRects().length > 0);

    const frame = window.requestAnimationFrame(() => {
      if (isTop()) (focusables()[0] ?? dialog)?.focus();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = focusables();
      if (!items.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown, true);
      const at = stack.lastIndexOf(id);
      if (at >= 0) stack.splice(at, 1);
      if (!stack.length) {
        document.body.style.overflow = previousOverflow;
        document.body.style.paddingRight = previousPadding;
        window.requestAnimationFrame(() => opener?.focus());
      }
    };
  }, [open, dialogRef]);
}
