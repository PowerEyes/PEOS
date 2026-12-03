import { cache } from "react";
import { isPreviewRequest, supabaseFresh, supabasePreview } from "./supabase/server";
import { getOrgId } from "./tenant";
export type GuideBody = { sections?: { heading?: string; body?: string; icon?: string }[]; table?: { headers: string[]; rows: string[][] }; stats?: { value: string; label: string }[]; [k: string]: any };
export type SitePage = { slug: string; kind: string; title: string; subtitle: string | null; hero_image: string | null; body: GuideBody; show_in_nav?: boolean; seo_title?: string | null; seo_description?: string | null; og_image?: string | null };
/** One DB read per slug per render. Returns null when the operator hid/deleted the page. */
export const getPage = cache(async (slug: string, preview = isPreviewRequest()): Promise<SitePage | null> => {
  try {
    const org = await getOrgId();
    const sb = preview ? supabasePreview() : supabaseFresh();
    let q = sb.from("site_pages").select("slug,kind,title,subtitle,hero_image,body,seo_title,seo_description,og_image").eq("org_id", org).eq("slug", slug);
    if (!preview) q = q.eq("is_active", true);
    const { data } = await q.maybeSingle();
    return (data as SitePage) ?? null;
  } catch { return null; }
});
