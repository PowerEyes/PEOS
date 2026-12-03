import { Suspense } from "react";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { Breadcrumb } from "@/components/Breadcrumb";
import { ProductFilters } from "@/components/ProductFilters";
import { ProductGrid } from "@/components/ProductGrid";
import { supabasePublic } from "@/lib/supabase/server";
import { getPage } from "@/lib/pages";
import { siteImgUrl, type Product } from "@/lib/types";
import { applyFilters, buildFacets, priceBounds, type Sp } from "@/lib/facets";

export const revalidate = 60;
export const metadata = { title: "Shop All", description: "Browse the products published by this store." };

/** W02 — all published catalogue kinds, with the shared filter grid and search. */
export default async function Page({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const rawQ = typeof searchParams.q === "string" ? searchParams.q.trim().slice(0, 80) : "";
  const sp: Sp = {};
  for (const [k, v] of Object.entries(searchParams)) {
    if (k === "q") continue;
    if (typeof v === "string") sp[k] = v;
    else if (Array.isArray(v) && typeof v[0] === "string") sp[k] = v[0];
  }

  const sb = supabasePublic();
  let query = sb.from("public_catalog").select("*")
    .order("bestseller", { ascending: false }).order("selling_price");
  // Keep the PostgREST `or()` expression well-formed even for odd user input.
  const safeQ = rawQ.replace(/[^a-zA-Z0-9 -]/g, " ").replace(/\s+/g, " ").trim();
  if (safeQ.length >= 2) {
    query = query.or(`model.ilike.%${safeQ}%,brand.ilike.%${safeQ}%,sku.ilike.%${safeQ}%,short_desc.ilike.%${safeQ}%`);
  }

  const [{ data }, hero] = await Promise.all([query.limit(300), getPage("hero-shop")]);
  const rows = (data ?? []) as any[];
  const facets = buildFacets(rows);
  const shown = applyFilters(rows, sp, facets);
  const img = siteImgUrl(hero?.hero_image ?? null);

  return (
    <div className="min-h-screen bg-white">
      <Header />
      <Breadcrumb strip items={[{ label: "Shop All" }]} />
      <section className="relative overflow-hidden bg-gradient-to-r from-navy-900 to-navy-800 px-4 py-10 text-center text-white sm:py-14">
        {img && <img src={img} alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />}
        <div className="relative">
          <h1 className="font-display text-3xl font-bold sm:text-4xl">{hero?.title ?? "Shop All"}</h1>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-200 sm:text-base">
            {hero?.subtitle ?? "Browse the frames, lenses and accessories currently published by this store."}
          </p>
          <form action="/shop" method="get" className="mx-auto mt-5 flex max-w-xl gap-2">
            <input name="q" defaultValue={rawQ} maxLength={80} placeholder="Search by brand, model or SKU" aria-label="Search the catalogue"
              className="min-w-0 flex-1 rounded-full border border-white/30 bg-white px-4 py-2.5 text-sm text-navy-900 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-gold-400" />
            <button type="submit" className="shrink-0 rounded-full bg-gold-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-gold-700">Search</button>
          </form>
        </div>
      </section>

      <div id="products" className="mx-auto max-w-7xl scroll-mt-24 px-4 sm:px-6 lg:px-8">
        <div className="grid gap-6 pt-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <Suspense fallback={null}>
            <ProductFilters facets={facets} bounds={priceBounds(rows)} total={rows.length} shown={shown.length} />
          </Suspense>
          <div className="min-w-0">
            {rawQ.length >= 2 && (
              <p className="pb-3 text-sm text-slate-500">
                {shown.length} result{shown.length === 1 ? "" : "s"} for “{rawQ}”
              </p>
            )}
            <ProductGrid products={shown as Product[]} kind="all" brands={[]} />
          </div>
        </div>
      </div>
      <Footer />
    </div>
  );
}
