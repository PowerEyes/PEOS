import type { SupabaseClient } from "@supabase/supabase-js";

// Branding block shared by every printed document (A5 landscape kit).
// Always scoped by org id: print links use a service client with no session,
// so an unscoped `organizations limit 1` could pick another tenant's row.
export type PrintBrand = {
  name: string; logo: string | null; address: string; phone: string; email: string;
  gstin: string | null; udyam: string | null; branchName: string;
};

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function getPrintBrand(sb: SupabaseClient, orgId: string, branchId?: string | null): Promise<PrintBrand> {
  const [{ data: org }, { data: logoRow }, { data: gstRow }, br] = await Promise.all([
    sb.from("organizations").select("name,legal_name,business_email,business_phone,billing_address").eq("id", orgId).maybeSingle(),
    sb.from("org_settings").select("value").eq("org_id", orgId).eq("key", "brand_logo_url").maybeSingle(),
    sb.from("org_settings").select("value").eq("org_id", orgId).eq("key", "gstin").maybeSingle(),
    branchId ? sb.from("branches").select("*").eq("id", branchId).maybeSingle() : Promise.resolve({ data: null as any }),
  ]);
  const b: any = br.data;
  return {
    name: s(b?.legal_name) || s(org?.legal_name) || s(org?.name),
    logo: s(logoRow?.value) || null,
    address: s(b?.address) || s(org?.billing_address),
    phone: s(b?.phone) || s(org?.business_phone),
    email: s(b?.email) || s(org?.business_email),
    gstin: s(b?.gstin) || s(gstRow?.value) || null,
    udyam: s(b?.udyam_no) || null,
    branchName: s(b?.name),
  };
}

export const signed = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? "" : (Number(v) >= 0 ? "+" : "") + Number(v).toFixed(2));
export const dmy = (x?: string | null, tz = "Asia/Kolkata") => {
  if (!x) return "";
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(new Date(x));
  const g = (t: string) => p.find((q) => q.type === t)?.value;
  return `${g("day")}-${g("month")}-${g("year")}`;
};
export const dmyTime = (x?: string | null, tz = "Asia/Kolkata") => {
  if (!x) return "";
  const t = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(x));
  return `${dmy(x, tz)} ${t}`;
};
// Reference design prints the clock as "05-06-2026 21:01 PM" — 24-hour time plus an
// AM/PM marker, so match it exactly rather than restyling the time.
export const dmyTimeMer = (x?: string | null, tz = "Asia/Kolkata") => {
  if (!x) return "";
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date(x)));
  return `${dmyTime(x, tz)} ${h >= 12 && h < 24 ? "PM" : "AM"}`;
};
