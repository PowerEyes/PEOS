import { supabaseServer } from "@/lib/supabase/server";
import { PagesStudio } from "./view";
export default async function Page() {
  const sb = supabaseServer();
  const [{ data }, { data: dr }] = await Promise.all([sb.from("site_pages").select("*").order("display_order"), sb.from("site_page_drafts").select("page_id, draft")]);
  const drafts = Object.fromEntries((dr ?? []).map((d: any) => [d.page_id, d.draft]));
  return <PagesStudio rows={data ?? []} siteUrl={process.env.NEXT_PUBLIC_WEB_URL || ""} drafts={drafts} />;
}
