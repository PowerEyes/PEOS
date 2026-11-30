"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { SiteSettings } from "./site";

// Client-side access to the public site settings (fed by the root layout).
// The type mirrors the server adapter in lib/site.ts; only types cross this
// boundary, never the server-only Supabase client.
export type { SiteSettings } from "./site";

const DEFAULT_CONTEXT: SiteSettings = {
  whatsappNumber: "",
  instagram: "",
  analyticsId: "",
  logoUrl: "",
  phones: [],
  hours: "",
  deliveryFee: 99,
  freeShippingThreshold: 999,
  themeAccent: "#C48A3F",
  currency: "INR",
  referralPoints: 200,
  referralDiscount: 100,
  reviewMinLength: 10,
  states: ["Tamil Nadu", "Andhra Pradesh", "Karnataka", "Kerala", "Maharashtra", "Delhi", "Gujarat", "Rajasthan", "West Bengal", "Other"],
};

const SiteCtx = createContext<SiteSettings>(DEFAULT_CONTEXT);

export function SiteProvider({ value, children }: { value: SiteSettings; children: ReactNode }) {
  return <SiteCtx.Provider value={value}>{children}</SiteCtx.Provider>;
}

export function useSite(): SiteSettings {
  return useContext(SiteCtx);
}
