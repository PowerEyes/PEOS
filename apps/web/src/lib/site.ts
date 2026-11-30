import { getOrgId } from "@/lib/tenant";
import { cache } from "react";
import { supabasePublic } from "./supabase/server";
import { DEFAULT_STOREFRONT, storefrontConfigFromRows, type StorefrontConfig } from "./storefront-config";

// Public site settings — read live from the public_site_settings view
// (migration 0026) plus the tenant-scoped public_storefront_settings view.
// Everything falls back to defaults when a view or a key is missing, so the
// site never breaks before migrations run. Both reads use the anon client with
// the request host header, so RLS still picks the same org as getOrgId().
export type SiteSettings = {
  whatsappNumber: string;
  instagram: string;
  analyticsId: string;
  /** ERP Company → Branding logo URL (`branding.logo_url`). */
  logoUrl: string;
  /** Store phone numbers (digits only) from active branches, main store first. */
  phones: string[];
  hours: string;
} & StorefrontConfig;

export const DEFAULT_SITE: SiteSettings = {
  ...DEFAULT_STOREFRONT,
  whatsappNumber: "",
  instagram: "",
  analyticsId: "",
  logoUrl: "",
  phones: [],
  hours: "Mon–Sun 10 AM – 9 PM",
};

function settingString(value: unknown): string {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const wrapped = value as Record<string, unknown>;
    return settingString(wrapped.value ?? wrapped.raw);
  }
  return typeof value === "string" ? value.trim() : "";
}

export const getSiteSettings = cache(async (): Promise<SiteSettings> => {
  try {
    const [{ data, error }, { data: storefrontRows }] = await Promise.all([
      supabasePublic().from("public_site_settings").select("key, value"),
      supabasePublic().from("public_storefront_settings").select("key, value"),
    ]);
    if (error) return DEFAULT_SITE;
    const s: SiteSettings = { ...DEFAULT_SITE };
    // Legacy adapter shape stays intact; resolver values are layered on top
    // so existing consumers keep working with the same camelCase fields.
    Object.assign(s, storefrontConfigFromRows((storefrontRows ?? []) as { key: string; value: unknown }[]));
    for (const r of storefrontRows ?? []) {
      if (r.key === "branding.logo_url" || r.key === "brand_logo_url") {
        s.logoUrl = settingString(r.value);
      }
    }
    for (const r of data ?? []) {
      const v = typeof r.value === "string" ? r.value : "";
      if (r.key === "whatsapp_number") {
        const d = v.replace(/\D/g, "");
        if (d) s.whatsappNumber = d;
      } else if (r.key === "instagram") {
        s.instagram = v;
      } else if (r.key === "analytics_id") {
        s.analyticsId = v;
      }
    }
    try {
      const { data: br } = await supabasePublic().from("branches").select("phone,opening_hours,is_default_pickup").eq("is_active", true).order("is_default_pickup",{ascending:false}).order("name");
      s.phones = (br ?? []).map((b: any) => String(b.phone ?? "").replace(/\D/g, "").slice(-10)).filter((x: string) => x.length === 10);
      const firstHours=(br??[])[0]?.opening_hours;
      if(firstHours&&typeof firstHours==="object")s.hours=Object.entries(firstHours).map(([day,h]:[string,any])=>`${day.slice(0,3)} ${h.closed?"Closed":`${h.open}–${h.close}`}`).join(" · ");
    } catch {}
    if (!s.phones.length && s.whatsappNumber) s.phones = [s.whatsappNumber.slice(-10)];
    return s;
  } catch {
    return DEFAULT_SITE;
  }
});

/** Display name of this website's organisation (database-driven; the anon key can no longer read the organizations table). */
export const getStoreName = cache(async (): Promise<string> => {
  try { const { data } = await supabasePublic().rpc("public_store_name", { p_org: await getOrgId() }); return (data as string) || "Our store"; } catch { return "Our store"; }
});
