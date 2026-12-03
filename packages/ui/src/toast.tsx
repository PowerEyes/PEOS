"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

export type ToastTone = "ok" | "err" | "info" | "warning";
export type ToastAction = { label: string; onClick: () => void };
export type ToastOptions = {
  tone?: ToastTone;
  duration?: number;
  action?: ToastAction;
};
export type ToastFn = ((msg: string, toneOrOptions?: ToastTone | ToastOptions) => number) & {
  dismiss: (id: number) => void;
  dismissAll: () => void;
};

type ToastItem = ToastOptions & { id: number; msg: string; tone: ToastTone };

const TONES: ToastTone[] = ["ok", "err", "info", "warning"];
const isTone = (value: unknown): value is ToastTone =>
  typeof value === "string" && (TONES as string[]).includes(value);

function normalizeOptions(value?: ToastTone | ToastOptions): ToastOptions {
  return typeof value === "string" ? { tone: value } : value ?? {};
}

const noopToast = Object.assign((_msg: string, _options?: ToastTone | ToastOptions) => 0, {
  dismiss: () => {},
  dismissAll: () => {},
});

const Ctx = createContext<ToastFn>(noopToast);
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const clearTimer = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setItems((list) => list.filter((item) => item.id !== id));
    },
    [clearTimer],
  );

  const dismissAll = useCallback(() => {
    timers.current.forEach((timer) => clearTimeout(timer));
    timers.current.clear();
    setItems([]);
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => clearTimeout(timer));
      timers.current.clear();
    },
    [],
  );

  const push = useCallback(
    (msg: string, toneOrOptions?: ToastTone | ToastOptions) => {
      const options = normalizeOptions(toneOrOptions);
      const tone: ToastTone = isTone(options.tone) ? options.tone : "ok";
      const id = ++idRef.current;
      const duration = options.duration ?? (tone === "err" ? 6000 : 4200);
      setItems((list) => [...list, { id, msg, tone, action: options.action }]);
      if (duration > 0) {
        timers.current.set(id, setTimeout(() => dismiss(id), duration));
      }
      return id;
    },
    [dismiss],
  );

  const api = useMemo(() => Object.assign(push, { dismiss, dismissAll }), [push, dismiss, dismissAll]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6">
        <AnimatePresence>
          {items.map((toast) => {
            const assertive = toast.tone === "err" || toast.tone === "warning";
            const style =
              toast.tone === "err"
                ? "bg-rose-600"
                : toast.tone === "warning"
                  ? "bg-amber-600"
                  : toast.tone === "info"
                    ? "bg-blue-700"
                    : "bg-navy-800";
            const Icon =
              toast.tone === "ok" ? CheckCircle2 : toast.tone === "err" || toast.tone === "warning" ? AlertTriangle : Info;
            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ y: 30, opacity: 0, scale: 0.95 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                role={assertive ? "alert" : "status"}
                aria-live={assertive ? "assertive" : "polite"}
                aria-atomic="true"
                className={`pointer-events-auto flex w-full max-w-md items-start gap-2.5 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-xl ${style}`}
              >
                <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-words">{toast.msg}</span>
                {toast.action && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.action?.onClick();
                      dismiss(toast.id);
                    }}
                    className="shrink-0 rounded-lg border border-white/30 px-2 py-1 text-xs font-semibold hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {toast.action.label}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  aria-label="Dismiss notification"
                  className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
