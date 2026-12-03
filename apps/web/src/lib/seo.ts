import { cache } from "react";
import { supabasePublic } from "@/lib/supabase/server";
import { getOrgId } from "@/lib/tenant";

export type SiteSeo = { siteTitle: string | null; siteDescription: string | null; ogImage: string | null; noindex: boolean };
const EMPTY: SiteSeo = { siteTitle: null, siteDescription: null, ogImage: null, noindex: false };
/** Public URL of an image uploaded through the ERP media library (storage path -> URL). */
export const siteImageUrl = (path?: string | null) => path ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/site-images/${path}` : undefined;

/** Site-wide SEO set in ERP > Website > SEO. Never throws: the site must render even if this table is empty. */
export const getSiteSeo = cache(async (): Promise<SiteSeo> => {
  try {
    const { data } = await supabasePublic().from("site_seo").select("site_title, site_description, og_image, noindex").eq("org_id", await getOrgId()).maybeSingle();
    return data ? { siteTitle: data.site_title, siteDescription: data.site_description, ogImage: data.og_image, noindex: !!data.noindex } : EMPTY;
  } catch { return EMPTY; }
});
