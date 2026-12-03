import { supabaseServer } from "@/lib/supabase/server";
import { SeoManager } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const [{ data: site }, { data: pages }] = await Promise.all([
    sb.from("site_seo").select("*").maybeSingle(),
    sb.from("site_pages").select("id, slug, title, subtitle, seo_title, seo_description, og_image, is_active").eq("kind", "page").order("display_order"),
  ]);
  return <SeoManager site={site} pages={pages ?? []} siteUrl={process.env.NEXT_PUBLIC_WEB_URL || ""} />;
}
