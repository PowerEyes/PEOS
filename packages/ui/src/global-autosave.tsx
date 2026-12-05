"use client";

import { useEffect, useRef, useState } from "react";

type FieldElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

type DraftPayload = {
  updatedAt: number;
  fields: Record<string, string | boolean>;
};

const PREFIX = "poweros_draft_v1:";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function isFieldElement(node: EventTarget | null): node is FieldElement {
  return (
    node instanceof HTMLInputElement ||
    node instanceof HTMLSelectElement ||
    node instanceof HTMLTextAreaElement
  );
}

function shouldSkipField(el: FieldElement): boolean {
  if (el.disabled || (!(el instanceof HTMLSelectElement) && el.readOnly)) return true;
  if (el.closest("[data-no-autosave='true']")) return true;
  if (el instanceof HTMLInputElement) {
    const t = (el.type || "text").toLowerCase();
    if (t === "password" || t === "file" || t === "hidden" || t === "submit" || t === "button" || t === "reset" || t === "image") {
      return true;
    }
    if (t === "search") return true;
  }
  const inDialog = Boolean(el.closest("[role='dialog']"));
  const inForm = Boolean(el.closest("form"));
  if (!inDialog && !inForm) {
    const ph = (el.getAttribute("placeholder") || "").toLowerCase();
    const aria = (el.getAttribute("aria-label") || "").toLowerCase();
    if (/\b(search|scan|filter)\b/.test(ph) || /\b(search|scan|filter)\b/.test(aria)) {
      return true;
    }
  }
  return false;
}

function normalizeKeyPart(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, 64);
}

function getScopeContainer(el: FieldElement): { container: Element; scopeId: string } {
  const dialog = el.closest("[role='dialog']");
  if (dialog) {
    const heading = dialog.querySelector("h1,h2,h3,[data-draft-title]")?.textContent || "dialog";
    const sub = dialog.querySelector("p")?.textContent || "";
    return {
      container: dialog,
      scopeId: `dialog:${normalizeKeyPart(heading)}:${normalizeKeyPart(sub)}`,
    };
  }
  const form = el.closest("form");
  if (form) {
    const forms = Array.from(document.querySelectorAll("form"));
    const idx = Math.max(0, forms.indexOf(form));
    const fid = form.getAttribute("data-draft-key") || form.id || `form_${idx}`;
    return { container: form, scopeId: `form:${normalizeKeyPart(fid)}` };
  }
  const main = el.closest("main") || document.body;
  return { container: main, scopeId: "page" };
}

function getScopeKey(appName: string, pathname: string, scopeId: string): string {
  return `${PREFIX}${appName}:${pathname}:${scopeId}`;
}

function getFieldKey(el: FieldElement, container: Element): string {
  const explicit = el.getAttribute("data-draft-key");
  if (explicit) return explicit;
  if (el instanceof HTMLInputElement && el.type === "radio" && el.name) {
    return `radio:${el.name}`;
  }
  if (el.name) return `name:${el.name}`;
  if (el.id) return `id:${el.id}`;
  const aria = el.getAttribute("aria-label");
  if (aria) return `aria:${normalizeKeyPart(aria)}`;
  const labelText = el.closest("label")?.querySelector("span,p,div")?.textContent || el.closest("label")?.textContent;
  if (labelText && labelText.trim()) return `lbl:${normalizeKeyPart(labelText)}`;
  const ph = el.getAttribute("placeholder");
  if (ph) return `ph:${normalizeKeyPart(ph)}`;
  const all = Array.from(container.querySelectorAll("input,select,textarea"));
  const idx = Math.max(0, all.indexOf(el));
  return `idx:${el.tagName.toLowerCase()}:${idx}`;
}

function setReactInputValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, val: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) {
    setter.call(el, val);
  } else {
    el.value = val;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function setReactChecked(el: HTMLInputElement, checked: boolean) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")?.set;
  if (setter) {
    setter.call(el, checked);
  } else {
    el.checked = checked;
  }
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function readDraft(key: string): DraftPayload | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraftPayload;
    if (!parsed || typeof parsed.updatedAt !== "number" || !parsed.fields) return null;
    if (Date.now() - parsed.updatedAt > MAX_AGE_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeDraft(key: string, fields: Record<string, string | boolean>) {
  try {
    if (Object.keys(fields).length === 0) {
      localStorage.removeItem(key);
      return;
    }
    const payload: DraftPayload = { updatedAt: Date.now(), fields };
    localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Global form auto-save & draft-resume controller.
 * Automatically persists every input, select, checkbox, radio, and textarea across
 * all modules, dialogs, drawers, and pages, and restores unsaved entries on return.
 */
export function GlobalFormAutoSave({ appName = "app" }: { appName?: string }) {
  const [pathname, setPathname] = useState("/");
  const isRestoringRef = useRef(false);
  const restoredSetRef = useRef<Set<string>>(new Set());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<Map<string, Record<string, string | boolean>>>(new Map());
  const [badge, setBadge] = useState<{ key: string; mode: "saved" | "restored" } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncPath = () => setPathname(window.location.pathname || "/");
    syncPath();
    const origPush = history.pushState.bind(history);
    const origReplace = history.replaceState.bind(history);
    history.pushState = (...args) => { origPush(...args); syncPath(); };
    history.replaceState = (...args) => { origReplace(...args); syncPath(); };
    window.addEventListener("popstate", syncPath);
    return () => {
      history.pushState = origPush;
      history.replaceState = origReplace;
      window.removeEventListener("popstate", syncPath);
    };
  }, []);

  useEffect(() => {
    restoredSetRef.current.clear();
    setBadge(null);

    const flushSaves = () => {
      for (const [k, fields] of pendingSaveRef.current.entries()) {
        const existing = readDraft(k)?.fields ?? {};
        writeDraft(k, { ...existing, ...fields });
        setBadge({ key: k, mode: "saved" });
      }
      pendingSaveRef.current.clear();
    };

    const restoreContainer = (container: Element) => {
      const fields = Array.from(container.querySelectorAll("input,select,textarea")).filter(isFieldElement);
      if (fields.length === 0) return;

      // Group fields by their exact scope key
      const byScope = new Map<string, { container: Element; els: FieldElement[] }>();
      for (const el of fields) {
        if (shouldSkipField(el)) continue;
        const { container: sc, scopeId } = getScopeContainer(el);
        const key = getScopeKey(appName, pathname, scopeId);
        const entry = byScope.get(key) ?? { container: sc, els: [] };
        entry.els.push(el);
        byScope.set(key, entry);
      }

      for (const [key, { container: sc, els }] of byScope.entries()) {
        const draft = readDraft(key);
        if (!draft) continue;

        let restoredAny = false;
        isRestoringRef.current = true;
        try {
          for (const el of els) {
            const fKey = getFieldKey(el, sc);
            if (!(fKey in draft.fields)) continue;
            const savedVal = draft.fields[fKey];
            const token = `${key}::${fKey}`;
            if (restoredSetRef.current.has(token)) continue;

            if (el instanceof HTMLInputElement && el.type === "checkbox") {
              const targetBool = Boolean(savedVal);
              if (el.checked !== targetBool) {
                setReactChecked(el, targetBool);
                restoredAny = true;
              }
              restoredSetRef.current.add(token);
            } else if (el instanceof HTMLInputElement && el.type === "radio") {
              const shouldCheck = el.value === String(savedVal);
              if (el.checked !== shouldCheck && shouldCheck) {
                setReactChecked(el, true);
                restoredAny = true;
              }
              restoredSetRef.current.add(token);
            } else {
              const strVal = String(savedVal ?? "");
              if (el.value !== strVal) {
                setReactInputValue(el, strVal);
                restoredAny = true;
              }
              restoredSetRef.current.add(token);
            }
          }
        } finally {
          isRestoringRef.current = false;
        }

        if (restoredAny) {
          setBadge({ key, mode: "restored" });
        }
      }
    };

    const onInputOrChange = (e: Event) => {
      if (isRestoringRef.current) return;
      if (!isFieldElement(e.target)) return;
      const el = e.target;
      if (shouldSkipField(el)) return;

      const { container, scopeId } = getScopeContainer(el);
      const key = getScopeKey(appName, pathname, scopeId);
      const fKey = getFieldKey(el, container);

      let val: string | boolean;
      if (el instanceof HTMLInputElement && el.type === "checkbox") {
        val = el.checked;
      } else if (el instanceof HTMLInputElement && el.type === "radio") {
        if (!el.checked) return;
        val = el.value;
      } else {
        val = el.value;
      }

      const bucket = pendingSaveRef.current.get(key) ?? {};
      bucket[fKey] = val;
      pendingSaveRef.current.set(key, bucket);

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(flushSaves, e.type === "change" ? 80 : 250);
    };

    const onSubmit = (e: Event) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (!form.checkValidity()) return;
      const firstField = Array.from(form.querySelectorAll("input,select,textarea")).find(isFieldElement);
      if (!firstField) return;
      const { scopeId } = getScopeContainer(firstField);
      const key = getScopeKey(appName, pathname, scopeId);
      setTimeout(() => {
        localStorage.removeItem(key);
        pendingSaveRef.current.delete(key);
        setBadge((b) => (b?.key === key ? null : b));
      }, 400);
    };

    // Initial restore for page-level forms after mount/hydration
    const initTimer = setTimeout(() => restoreContainer(document.body), 120);

    // Watch for newly opened Drawers, Modals, or conditional form tabs
    const mo = new MutationObserver((mutations) => {
      let shouldScan = false;
      for (const m of mutations) {
        if (m.addedNodes.length > 0) {
          shouldScan = true;
          break;
        }
      }
      if (shouldScan) {
        setTimeout(() => restoreContainer(document.body), 60);
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });

    document.addEventListener("input", onInputOrChange, true);
    document.addEventListener("change", onInputOrChange, true);
    document.addEventListener("submit", onSubmit, true);

    return () => {
      clearTimeout(initTimer);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      flushSaves();
      mo.disconnect();
      document.removeEventListener("input", onInputOrChange, true);
      document.removeEventListener("change", onInputOrChange, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, [appName, pathname]);

  if (!badge) return null;

  return (
    <div className="fixed bottom-20 left-4 z-50 flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-600 shadow-lg backdrop-blur-sm lg:bottom-4 print:hidden">
      <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
      <span>{badge.mode === "restored" ? "Draft restored" : "Draft auto-saved"}</span>
      <button
        type="button"
        onClick={() => {
          try { localStorage.removeItem(badge.key); } catch {}
          setBadge(null);
        }}
        className="ml-1 font-semibold text-rose-600 hover:underline"
      >
        Discard
      </button>
      <button
        type="button"
        onClick={() => setBadge(null)}
        aria-label="Hide draft indicator"
        className="ml-0.5 text-slate-400 hover:text-slate-600"
      >
        ✕
      </button>
    </div>
  );
}
