import { supabaseServer } from "@/lib/supabase/server";
import { MediaLibrary } from "./view";
export const dynamic = "force-dynamic";

/** Every storage path referenced by website content, so the library can show "in use" and warn before deleting. */
async function usedPaths(sb: ReturnType<typeof supabaseServer>) {
  const used = new Set<string>();
  const add = (v: unknown) => { if (typeof v === "string") for (const m of v.matchAll(/[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z]+/gi)) used.add(m[0]); };
  const scan = (v: any) => { if (v == null) return; if (typeof v === "string") add(v); else if (Array.isArray(v)) v.forEach(scan); else if (typeof v === "object") Object.values(v).forEach(scan); };
  const tables: [string, string][] = [["website_content", "image_path,body"], ["offers", "image_url"], ["blog_posts", "cover_image,body"], ["site_pages", "hero_image,og_image,body"], ["site_seo", "og_image"], ["branches", "*"]];
  for (const [t, cols] of tables) { const { data } = await sb.from(t).select(cols).limit(2000); scan(data); }
  return Array.from(used);
}
export default async function Page() {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const { data: me } = await sb.from("profiles").select("org_id").eq("id", user?.id ?? "").single();
  const org = me?.org_id as string | undefined;
  const files = org ? ((await sb.storage.from("site-images").list(org, { limit: 500, sortBy: { column: "created_at", order: "desc" } })).data ?? []).filter((f) => f.name && f.id) : [];
  return <MediaLibrary org={org ?? ""} base={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/site-images`} files={files.map((f: any) => ({ name: f.name, size: f.metadata?.size ?? 0, created: f.created_at }))} used={org ? await usedPaths(sb) : []} />;
}
