import { notFound } from "next/navigation";
import { ContentPage } from "@/components/ContentPage";
import { getPage } from "@/lib/pages";
import { siteImageUrl } from "@/lib/seo";
export const revalidate = 0;
// Any page created in ERP > Website > Pages is served here (e.g. /lens-guide, /shipping). Real routes such as /about win over this.
// Only kind "page" is public: guides, hero and config rows are internal content blocks.
export async function generateMetadata({ params }: { params: { slug: string } }) {
  const p = await getPage(params.slug); if (p?.kind !== "page") return {};
  const title = p.seo_title || p.title, description = p.seo_description || p.subtitle || undefined, img = siteImageUrl(p.og_image);
  return { title, description, alternates: { canonical: `/${params.slug}` }, openGraph: { title, description, ...(img ? { images: [{ url: img }] } : {}) } };
}
export default async function Page({ params }: { params: { slug: string } }) {
  const p = await getPage(params.slug); if (!p || p.kind !== "page") notFound();
  return <ContentPage slug={params.slug} />;
}
