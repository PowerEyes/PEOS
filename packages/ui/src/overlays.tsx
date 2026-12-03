"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { Button } from "./design-system";

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Escape, focus trap, focus restoration and body scroll lock for overlays. */
function useDialogA11y(
  open: boolean,
  onClose: () => void,
  dialogRef: React.RefObject<HTMLElement>,
  initialFocusRef?: React.RefObject<HTMLElement>,
) {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    const previousPadding = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;

    const focusable = () =>
      Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
        (element) => element.getClientRects().length > 0,
      );

    const frame = window.requestAnimationFrame(() => {
      const target = initialFocusRef?.current ?? focusable()[0] ?? dialog;
      target?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = focusable();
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

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPadding;
      window.requestAnimationFrame(() => opener?.focus());
    };
  }, [open, dialogRef, initialFocusRef]);
}

type Props = {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  closeOnBackdrop?: boolean;
  closeDisabled?: boolean;
  hideClose?: boolean;
  initialFocusRef?: React.RefObject<HTMLElement>;
};

function OverlayHeader({
  titleId,
  subtitleId,
  title,
  subtitle,
  onClose,
  closeDisabled,
  hideClose,
}: {
  titleId: string;
  subtitleId: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  closeDisabled?: boolean;
  hideClose?: boolean;
}) {
  return (
    <header className="flex items-start justify-between border-b border-slate-100 px-4 py-3.5 sm:px-6 sm:py-4">
      <div className="min-w-0 pr-2">
        <h2 id={titleId} className="truncate text-base font-semibold text-navy-900 sm:text-lg">
          {title}
        </h2>
        {subtitle && (
          <p id={subtitleId} className="truncate text-xs text-slate-500 sm:text-sm">
            {subtitle}
          </p>
        )}
      </div>
      {!hideClose && (
        <button
          type="button"
          onClick={onClose}
          disabled={closeDisabled}
          aria-label="Close"
          className="shrink-0 rounded-full bg-slate-100 p-2 transition hover:bg-slate-200 disabled:opacity-50"
        >
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </header>
  );
}

/** Right drawer on desktop, full-height sheet on mobile. */
export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  wide,
  closeOnBackdrop = true,
  closeDisabled,
  hideClose,
  initialFocusRef,
}: Props) {
  const dialogRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  useDialogA11y(open, onClose, dialogRef, initialFocusRef);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div
            className="absolute inset-0 bg-navy-900/50 backdrop-blur-sm"
            onClick={closeOnBackdrop && !closeDisabled ? onClose : undefined}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.aside
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={subtitle ? subtitleId : undefined}
            tabIndex={-1}
            className={`absolute right-0 top-0 flex h-full w-full max-w-[100vw] flex-col bg-white shadow-2xl outline-none ${wide ? "sm:max-w-2xl lg:max-w-3xl" : "sm:max-w-lg lg:max-w-xl"}`}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
          >
            <OverlayHeader
              titleId={titleId}
              subtitleId={subtitleId}
              title={title}
              subtitle={subtitle}
              onClose={onClose}
              closeDisabled={closeDisabled}
              hideClose={hideClose}
            />
            <div className="flex-1 overflow-y-auto px-4 py-4 overscroll-contain sm:px-6 sm:py-5">
              {children}
            </div>
            {footer && (
              <footer className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-white/95 px-4 py-3.5 backdrop-blur sm:gap-3 sm:px-6 sm:py-4">
                {footer}
              </footer>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

/** Centered modal on desktop, bottom sheet on mobile. */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  wide,
  closeOnBackdrop = true,
  closeDisabled,
  hideClose,
  initialFocusRef,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  useDialogA11y(open, onClose, dialogRef, initialFocusRef);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4 lg:p-6">
          <motion.div
            className="absolute inset-0 bg-navy-900/50 backdrop-blur-sm"
            onClick={closeOnBackdrop && !closeDisabled ? onClose : undefined}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={subtitle ? subtitleId : undefined}
            tabIndex={-1}
            className={`relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl outline-none sm:rounded-2xl ${wide ? "sm:max-w-4xl lg:max-w-5xl" : "sm:max-w-xl lg:max-w-2xl"}`}
            initial={{ y: 60, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 60, opacity: 0 }}
            transition={{ type: "spring", damping: 28, stiffness: 320 }}
          >
            <OverlayHeader
              titleId={titleId}
              subtitleId={subtitleId}
              title={title}
              subtitle={subtitle}
              onClose={onClose}
              closeDisabled={closeDisabled}
              hideClose={hideClose}
            />
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
              {children}
            </div>
            {footer && (
              <footer className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 border-t border-slate-100 bg-white/95 px-4 py-3.5 backdrop-blur sm:flex-row sm:items-center sm:justify-end sm:gap-3 sm:px-6 sm:py-4">
                {footer}
              </footer>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export type ConfirmTone = "primary" | "danger" | "warning";

export type ConfirmDialogProps = {
  open: boolean;
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel?: React.ReactNode;
  cancelLabel?: React.ReactNode;
  tone?: ConfirmTone;
  /** Require the user to type this exact value before confirming. */
  requireText?: string;
  /** Extra form content, e.g. a reason field for prompt replacements. */
  children?: React.ReactNode;
  confirmDisabled?: boolean;
  busy?: boolean;
  wide?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
};

/** Shared replacement for native confirm/prompt. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  requireText,
  children,
  confirmDisabled,
  busy: externalBusy,
  wide,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setTyped("");
    setError(null);
    setBusy(false);
  }, [open]);

  const working = externalBusy || busy;
  const typedOk = !requireText || typed.trim() === requireText.trim();
  const confirm = async () => {
    if (working || !typedOk || confirmDisabled) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not complete this action.");
      setBusy(false);
    }
  };

  const variant = tone === "danger" ? "danger" : "primary";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      closeDisabled={working}
      closeOnBackdrop={!working}
      hideClose={working}
      wide={wide}
      initialFocusRef={requireText ? inputRef : cancelRef}
      footer={
        <>
          <Button ref={cancelRef} type="button" variant="secondary" onClick={onClose} disabled={working}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant}
            onClick={() => void confirm()}
            disabled={working || !typedOk || confirmDisabled}
            aria-busy={working || undefined}
          >
            {working && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {description && <p className="text-sm leading-6 text-slate-600">{description}</p>}
        {requireText && (
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium text-slate-700">
              Type <span className="font-semibold text-slate-950">{requireText}</span> to confirm
            </span>
            <input
              ref={inputRef}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              className="field"
              placeholder={requireText}
            />
          </label>
        )}
        {children}
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

export type ConfirmOptions = Omit<ConfirmDialogProps, "open" | "onConfirm" | "onClose">;

type PendingConfirm = { options: ConfirmOptions; resolve: (ok: boolean) => void };

const ConfirmCtx = createContext<(options: ConfirmOptions) => Promise<boolean>>(
  () => Promise.resolve(false),
);
/** Promise-based confirmation for replacing native confirm/prompt flows. */
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = useState<PendingConfirm | null>(null);
  const pendingRef = useRef<PendingConfirm | null>(null);

  const settle = useCallback((ok: boolean) => {
    const current = pendingRef.current;
    if (!current) return;
    pendingRef.current = null;
    setRequest(null);
    current.resolve(ok);
  }, []);

  const ask = useCallback(
    (options: ConfirmOptions) => {
      pendingRef.current?.resolve(false);
      return new Promise<boolean>((resolve) => {
        const next: PendingConfirm = { options, resolve };
        pendingRef.current = next;
        setRequest(next);
      });
    },
    [],
  );

  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {request && (
        <ConfirmDialog
          open
          {...request.options}
          onConfirm={() => settle(true)}
          onClose={() => settle(false)}
        />
      )}
    </ConfirmCtx.Provider>
  );
}
