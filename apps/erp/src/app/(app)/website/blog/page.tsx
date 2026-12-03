import { supabaseServer } from "@/lib/supabase/server";
import { BlogManager } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const { data } = await supabaseServer().from("blog_posts").select("*").order("created_at", { ascending: false }).limit(200);
  return <BlogManager rows={data ?? []} siteUrl={process.env.NEXT_PUBLIC_WEB_URL || ""} />;
}
