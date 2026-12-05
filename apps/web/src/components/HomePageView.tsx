import Link from "next/link";
import { Fragment } from "react";
import { isPreviewEnabled, supabasePreview, supabasePublic } from "@/lib/supabase/server";
import { ProductCard } from "@/components/ProductCard";
import { HeroSlider, type HeroSlide } from "@/components/HeroSlider";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { imgUrl, siteImgUrl, LENS_TYPES, LIFESTYLE } from "@/lib/types";
import type { Product } from "@/lib/types";
import { MapPin, ChevronRight, ArrowRight, MessageCircle, Sun, Sparkles } from "lucide-react";
import { getSiteSettings } from "@/lib/site";
import { getOrgId } from "@/lib/tenant";
import { waHref, igHref } from "@/lib/wa";
import { safeHref } from "@/lib/href";
import { StoreImage } from "@/components/StoreImage";
import { CategoryIcon, ShapeSilhouette, TrustIcon } from "@/components/HomeIcons";

// Blocks rendered by <Header/> / <Footer/> rather than by the section loop
// below. They still carry registry rows (so they can be hidden/reordered in the
// ERP), but their markup lives in those components.
const CHROME = new Set(["announcement", "site_logo", "nav", "footer"]);

async function getData(preview: boolean) {
  const sb = preview ? supabasePreview() : supabasePublic();
  const orgId = preview ? await getOrgId() : null;
  const scope = (q: any) => (preview && orgId ? q.eq("org_id", orgId) : q);
  const today = new Date().toISOString().slice(0, 10);
  const contentQuery = preview
    ? sb.from("website_content").select("*")
    : sb.from("website_content").select("*").eq("is_active", true)
        .or(`valid_from.is.null,valid_from.lte.${today}`);

  const [
    { data: sections },
    { data: content },
    { data: featured },
    { data: sunBest },
    { data: branches },
    { data: reviews },
    { data: brands },
  ] = await Promise.all([
    scope(sb.from("website_sections").select("*").order("display_order")),
    scope(contentQuery.order("section").order("display_order")),
    scope(sb.from("public_catalog").select("*").eq("bestseller", true).limit(10)),
    scope(sb.from("public_catalog").select("*").eq("kind", "sunglass").eq("bestseller", true).limit(6)),
    scope(sb.from("branches").select("name,address,phone,image_path,image_alt").eq("is_active", true).order("is_default_pickup", { ascending: false }).order("name")),
    scope(sb.from("product_reviews")
      .select("id,reviewer_name,rating,title,body,images,created_at,product_id,products(id,model,images,visible_on_website,brands(name))")
      .eq("status", "approved").order("created_at", { ascending: false }).limit(20)),
    scope(sb.from("brands").select("id,name").order("name").limit(12)),
  ]);

  // If no bestseller products are flagged yet, fall back to any visible catalog items so Best Sellers never renders empty.
  let bestList = (featured ?? []) as Product[];
  if (bestList.length < 5) {
    const { data: fallbackProds } = await scope(sb.from("public_catalog").select("*").limit(10));
    const seen = new Set(bestList.map((p) => p.id));
    for (const p of (fallbackProds ?? []) as Product[]) {
      if (!seen.has(p.id)) {
        bestList.push(p);
        seen.add(p.id);
      }
      if (bestList.length >= 10) break;
    }
  }

  const ugc = (reviews ?? [])
    .map((r: any) => ({ ...r, product: r.products ? {
      brand: r.products.brands?.name ?? null, model: r.products.model,
      images: r.products.images, visible: r.products.visible_on_website,
    } : null }))
    .filter((r: any) => r.images?.length || (r.product?.visible && r.product?.images?.length))
    .slice(0, 10);

  return {
    sections: (sections ?? []) as any[],
    content: (content ?? []) as any[],
    featured: bestList,
    sunBest: (sunBest ?? []) as Product[],
    branches: (branches ?? []) as any[],
    ugc: ugc as any[],
    brands: (brands ?? []) as { id: string; name: string }[],
  };
}

function PreviewMarker({ off, label, inactive }: { off: boolean; label: string; inactive: string[] }) {
  const name = label.replace(/_/g, " ");
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-y-2 border-dashed border-amber-400 bg-amber-50 px-4 py-2 text-[11px] text-amber-900 sm:px-6 lg:px-8">
      <span className="font-semibold uppercase tracking-wider">{name}</span>
      {off && <span className="text-amber-700">— switched off in the ERP, shown here for preview</span>}
      {inactive.length > 0 && (
        <span className="text-amber-700">
          {`${off ? "and " : "— "}${inactive.length} card${inactive.length === 1 ? "" : "s"} hidden from visitors: ${inactive.join(", ")}`}
        </span>
      )}
    </div>
  );
}

/** Reusable 2-column Promo Bento Row matching the attached design. */
function PromoBentoRow({ items }: { items: { key?: string; title: string; subtitle?: string; cta_label?: string; cta_link?: string; bg_color?: string; image_path?: string | null; image_alt?: string | null; dark?: boolean }[] }) {
  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((b, i) => {
          const img = siteImgUrl(b.image_path);
          const isDark = b.dark ?? /slate-[789]|navy-[89]|emerald-9|teal-9|black/.test(b.bg_color || "");
          return (
            <Link
              key={b.key || b.title || i}
              href={safeHref(b.cta_link, "/eyeglasses")}
              className={`group relative flex min-h-[210px] items-center justify-between overflow-hidden rounded-2xl bg-gradient-to-br ${b.bg_color || (i % 2 === 0 ? "from-amber-50 to-yellow-50" : "from-slate-900 to-navy-900")} p-6 sm:p-8 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg`}
            >
              {img && (
                <StoreImage
                  src={img}
                  alt={b.image_alt || b.title}
                  width={900}
                  height={500}
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className={`absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105 ${isDark ? "opacity-45" : "opacity-25"}`}
                />
              )}
              <div className={`relative z-10 max-w-[68%] space-y-2 ${isDark ? "text-white" : "text-navy-900"}`}>
                <h3 className="font-display text-xl font-extrabold uppercase leading-tight sm:text-2xl">
                  {b.title}
                </h3>
                {b.subtitle && (
                  <p className={`text-xs sm:text-sm ${isDark ? "text-slate-200" : "text-slate-600"}`}>
                    {b.subtitle}
                  </p>
                )}
                <span className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[11px] font-bold uppercase tracking-wider shadow-sm transition ${isDark ? "bg-white text-navy-900 group-hover:bg-gold-400" : "bg-navy-900 text-white group-hover:bg-navy-800"}`}>
                  {b.cta_label || "Shop Now"} <ArrowRight size={12} />
                </span>
              </div>
              {!img && (
                <div className={`relative z-10 hidden sm:flex h-28 w-28 shrink-0 items-center justify-center rounded-2xl ${isDark ? "bg-white/10 text-white/80" : "bg-white/70 text-navy-900/70"} backdrop-blur-sm`}>
                  <span className="text-4xl">{i % 2 === 0 ? "👓" : "🕶️"}</span>
                </div>
              )}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export default async function HomePageView({ searchParams, basePath = "/" }: {
  searchParams?: { preview?: string; k?: string };
  basePath?: string;
}) {
  const preview = isPreviewEnabled(searchParams);
  const site = await getSiteSettings();
  const { sections, content, featured, sunBest, branches, ugc, brands } = await getData(preview);

  const visible = preview ? sections : sections.filter((s: any) => s.enabled !== false);
  const renderable = visible.filter((s: any) => !CHROME.has(s.key));
  const pos = (k: string) => renderable.findIndex((s: any) => s.key === k);
  const prevOf = (k: string) => renderable[pos(k) - 1]?.key;
  const nextOf = (k: string) => renderable[pos(k) + 1]?.key;

  const rowsOf = (k: string) => content.filter((c: any) => c.section === k);

  const hiddenSections = new Set(sections.filter((s: any) => s.enabled === false).map((s: any) => s.key));
  const inactiveBySection = new Map<string, string[]>();
  if (preview) for (const c of content) if (!c.is_active) {
    const list = inactiveBySection.get(c.section) ?? [];
    list.push(c.title || c.key || "(untitled card)");
    inactiveBySection.set(c.section, list);
  }

  const GUT = "px-4 sm:px-6 lg:px-8";
  const primaryBranch = branches[0];

  return (
    <div className="min-h-screen bg-white">
      {preview && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b-2 border-dashed border-amber-500 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 sm:px-6 lg:px-8">
          <span>Preview mode — hidden blocks and cards are shown below. Visitors never see these.</span>
          <a href={basePath} className="ml-auto rounded-lg bg-navy-900 px-2.5 py-1 text-white transition hover:bg-navy-800">Exit preview</a>
        </div>
      )}
      <Header />
      {(() => {
        const blocks = renderable.map((s: any, i: number) => {
        const prev = renderable[i - 1]?.key;
        const next = renderable[i + 1]?.key;

        /* ─── HERO ─────────────────────────────────────────────── */
        if (s.key === "hero") {
          const items = rowsOf("hero");
          const badgeRow = items.find((x: any) => x.key === "badge") ?? { title: "Frames for every", subtitle: "Generation" };
          const defaultFeatures = [
            { icon: "👁️", title: "Expert Eye Care" },
            { icon: "📋", title: "Prescription Support" },
            { icon: "🏪", title: "Real Stores" },
            { icon: "👨‍👩‍👧", title: "Family Vision ID" },
          ];
          const slideRows = items
            .filter((x: any) => x.key !== "badge" && !x.parent_key && x.title &&
              (x.key === "main" || String(x.key ?? "").startsWith("slide") || !!x.cta_label))
            .sort((a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0));
          const source = slideRows.length ? slideRows : [{
            key: "main",
            title: "SEE BRIGHTER\nLIVE BOLDER",
            subtitle: "Trendy frames for every style. Clear vision for every moment.",
            badge: "",
            cta_label: "Shop Now",
            cta_link: "/eyeglasses",
            cta2_label: "",
            cta2_link: "/eye-test",
          }];
          const slides: HeroSlide[] = source.map((row: any) => {
            const feats = items.filter((x: any) => x.parent_key === (row.key || "main"));
            return {
              key: row.key,
              badge: row.badge,
              title: row.title || "SEE BRIGHTER\nLIVE BOLDER",
              subtitle: row.subtitle,
              image: siteImgUrl(row.image_path) || siteImgUrl(s.image_path),
              imageAlt: row.image_alt || s.image_alt,
              videoUrl: row.video_url,
              ctaLabel: row.cta_label || "Shop Now",
              ctaLink: row.cta_link || "/eyeglasses",
              cta2Label: row.cta2_label,
              cta2Link: row.cta2_link,
              features: (feats.length ? feats : defaultFeatures).map((f: any) => ({ icon: f.icon, title: f.title })),
              cornerTitle: badgeRow.title,
              cornerSubtitle: badgeRow.subtitle,
            };
          });
          return <Fragment key={s.key}><HeroSlider slides={slides} /></Fragment>;
        }

        /* ─── CATEGORY QUICK-ICON STRIP (8 circular icon cards) ── */
        if (s.key === "category_card") {
          const items = rowsOf("category_card");
          const cards = items.length ? items : [
            { title: "Eyeglasses", cta_link: "/eyeglasses", icon: "👓" },
            { title: "Sunglasses", cta_link: "/sunglasses", icon: "🕶️" },
            { title: "Contact Lenses", cta_link: "/contact-lenses", icon: "👁️" },
            { title: "Computer Glasses", cta_link: "/computer-glasses", icon: "💻" },
            { title: "Kids Eyewear", cta_link: "/kids", icon: "🧒" },
            { title: "Lens & Coatings", cta_link: "/lenses", icon: "🔬" },
            { title: "Offers", cta_link: "/offers", icon: "🎁" },
            { title: "Free Eye Test", cta_link: "/eye-test", icon: "👁️" },
          ];
          return (
            <Fragment key={s.key}>
              <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
                <div className="grid grid-cols-4 gap-3 sm:grid-cols-8 sm:gap-4">
                  {cards.slice(0, 8).map((c: any) => {
                    const img = siteImgUrl(c.image_path);
                    return (
                      <Link
                        key={c.key || c.title}
                        href={safeHref(c.cta_link, "/eyeglasses")}
                        className="group flex flex-col items-center gap-2.5 text-center"
                      >
                        <div className="grid h-16 w-16 place-items-center overflow-hidden rounded-full border-2 border-slate-200/80 bg-white shadow-sm transition group-hover:-translate-y-1 group-hover:border-navy-900 group-hover:shadow-md sm:h-[74px] sm:w-[74px]">
                          {img ? (
                            <StoreImage src={img} alt={c.image_alt || c.title} width={96} height={96} sizes="74px" className="h-full w-full object-cover" />
                          ) : (
                            <CategoryIcon title={c.title} icon={c.icon} />
                          )}
                        </div>
                        <span className="text-[11px] font-semibold leading-tight text-slate-700 group-hover:text-navy-900 sm:text-xs">
                          {c.title}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            </Fragment>
          );
        }

        /* ─── PROMO GRID 1 (Find Your Perfect Frames + Sunglasses) ─ */
        if (s.key === "promo_grid_1") {
          const items = rowsOf("promo_grid_1");
          const fallback = [
            { title: "Find Your Perfect Frames", subtitle: "Latest styles for every personality.", cta_label: "Shop Now", cta_link: "/eyeglasses", bg_color: "from-amber-50 via-yellow-50 to-orange-50", dark: false },
            { title: "Sunglasses That Move With You", subtitle: "Style. Protection. Everyday.", cta_label: "Shop Now", cta_link: "/sunglasses", bg_color: "from-slate-900 via-navy-900 to-slate-800", dark: true },
          ];
          return <Fragment key={s.key}><PromoBentoRow items={items.length ? items : fallback} /></Fragment>;
        }

        /* ─── BEST SELLERS (5-column product grid + View All pill) ─ */
        if (s.key === "best_seller") {
          const tabs = rowsOf("best_seller");
          return (
            <Fragment key={s.key}>
              <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
                <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-navy-900 sm:text-3xl">
                      {s.title || "Best Sellers"}
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      {s.subtitle || "Customer favourites, handpicked for you."}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {tabs.length > 0 && tabs.map((t: any, n: number) => (
                      <Link
                        key={t.key || n}
                        href={safeHref(t.cta_link)}
                        className="hidden sm:inline-flex rounded-full border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-navy-900 hover:border-navy-900 transition"
                      >
                        {t.title}
                      </Link>
                    ))}
                    <Link
                      href={safeHref(s.cta_link, "/eyeglasses?sort=bestseller")}
                      className="inline-flex items-center gap-1.5 rounded-full bg-navy-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-navy-800"
                    >
                      {s.cta_label || "View All"} <ArrowRight size={13} />
                    </Link>
                  </div>
                </div>
                {featured.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
                    {featured.slice(0, 5).map((p) => <ProductCard key={p.id} p={p} />)}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                    {[1, 2, 3, 4, 5].map((n) => <div key={n} className="aspect-[4/5] animate-pulse rounded-2xl bg-slate-100" />)}
                  </div>
                )}
              </section>
            </Fragment>
          );
        }

        /* ─── PROMO GRID 2 (Blue Light Defense + Make The Moment Yours) ─ */
        if (s.key === "promo_grid_2") {
          const items = rowsOf("promo_grid_2");
          const fallback = [
            { title: "Blue Light Defense For Modern Life", subtitle: "Work. Study. Screen. See Better.", cta_label: "Shop Now", cta_link: "/computer-glasses", bg_color: "from-stone-100 via-amber-50/70 to-stone-50", dark: false },
            { title: "Make The Moment Yours", subtitle: "Designer frames for every mood.", cta_label: "Shop Now", cta_link: "/eyeglasses", bg_color: "from-emerald-950 via-teal-900 to-slate-900", dark: true },
          ];
          return <Fragment key={s.key}><PromoBentoRow items={items.length ? items : fallback} /></Fragment>;
        }

        /* ─── TRUST / VALUE PROPOSITION BAR ─────────────────────── */
        if (s.key === "trust_bar") {
          const items = rowsOf("trust_bar");
          const list = items.length ? items : [
            { title: "Free Eye Testing", icon: "eye", cta_link: "/eye-test" },
            { title: "Fast Spectacle Delivery", icon: "clock", cta_link: "/shipping" },
            { title: "Same-Day Repairs", icon: "wrench", cta_link: "/repair" },
            { title: "Genuine Lenses & Brands", icon: "shield", cta_link: "/quality-check" },
          ];
          return (
            <Fragment key={s.key}>
              <section className="my-4 bg-navy-900 text-white">
                <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-8 sm:px-6 md:grid-cols-4 lg:px-8">
                  {list.map((t: any, idx: number) => (
                    <Link
                      key={t.key || idx}
                      href={safeHref(t.cta_link, "/about")}
                      className="group flex flex-col items-center gap-2.5 text-center transition hover:opacity-90"
                    >
                      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/15 transition group-hover:scale-105">
                        <TrustIcon icon={t.icon || t.title} />
                      </div>
                      <span className="text-xs font-bold uppercase tracking-wider text-white sm:text-[13px]">
                        {t.title}
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            </Fragment>
          );
        }

        /* ─── KIDS EYEWEAR FULL-WIDTH BANNER ───────────────────── */
        if (s.key === "kids_banner") {
          const item = rowsOf("kids_banner")[0] ?? {
            title: "Kids Eyewear Built For Brighter Tomorrows",
            subtitle: "Safe. Stylish. Durable.",
            badge: "Happy Eyes, Brighter Days",
            cta_label: "Shop Now",
            cta_link: "/kids",
            bg_color: "from-sky-100 via-sky-50 to-amber-50",
          };
          const img = siteImgUrl(item.image_path);
          return (
            <Fragment key={s.key}>
              <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
                <div className={`relative overflow-hidden rounded-3xl bg-gradient-to-r ${item.bg_color || "from-sky-100 via-sky-50 to-amber-50"} px-6 py-10 sm:px-12 sm:py-12`}>
                  <Sun size={48} className="pointer-events-none absolute right-1/3 top-4 text-amber-400/50" aria-hidden />
                  <Sparkles size={24} className="pointer-events-none absolute right-10 bottom-6 text-sky-400/60" aria-hidden />
                  <div className="relative z-10 grid items-center gap-8 md:grid-cols-12">
                    <div className="space-y-3 md:col-span-7">
                      <h2 className="font-display text-2xl font-extrabold uppercase leading-tight text-navy-900 sm:text-4xl">
                        {item.title}
                      </h2>
                      {item.subtitle && (
                        <p className="text-sm font-medium text-slate-700 sm:text-base">{item.subtitle}</p>
                      )}
                      <div className="pt-2">
                        <Link
                          href={safeHref(item.cta_link, "/kids")}
                          className="inline-flex items-center gap-2 rounded-full bg-navy-900 px-6 py-3 text-xs font-bold uppercase tracking-wider text-white shadow-sm transition hover:bg-navy-800"
                        >
                          {item.cta_label || "Shop Now"} <ArrowRight size={13} />
                        </Link>
                      </div>
                    </div>
                    <div className="flex items-center justify-center md:col-span-5">
                      {img ? (
                        <StoreImage
                          src={img}
                          alt={item.image_alt || item.title}
                          width={700}
                          height={450}
                          sizes="(max-width: 768px) 100vw, 40vw"
                          className="h-48 w-full rounded-2xl object-cover shadow-md sm:h-56"
                        />
                      ) : (
                        <div className="rounded-2xl bg-white/75 px-6 py-5 text-center shadow-sm backdrop-blur-sm">
                          <p className="text-4xl mb-2">🧒👓</p>
                          <p className="font-display text-lg font-bold italic text-navy-900">
                            {item.badge || "Happy Eyes, Brighter Days"}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            </Fragment>
          );
        }

        /* ─── PROMO GRID 3 (Stylish Frames + Computer Glasses) ──── */
        if (s.key === "promo_grid_3") {
          const items = rowsOf("promo_grid_3");
          const fallback = [
            { title: "Stylish Frames For Every You", subtitle: "Classic. Trendy. Timeless.", cta_label: "Shop Now", cta_link: "/eyeglasses", bg_color: "from-rose-50 via-pink-50 to-amber-50", dark: false },
            { title: "Computer Glasses Work Smarter See Clearer", subtitle: "Reduce digital strain with blue light lenses.", cta_label: "Shop Now", cta_link: "/computer-glasses", bg_color: "from-indigo-100 via-violet-50 to-sky-50", dark: false },
          ];
          return <Fragment key={s.key}><PromoBentoRow items={items.length ? items : fallback} /></Fragment>;
        }

        /* ─── SHOP BY FRAME SHAPE (6-column shape grid) ────────── */
        if (s.key === "shape_chip") {
          const items = rowsOf("shape_chip");
          const defaultShapes = ["Round", "Rectangle", "Square", "Cat Eye", "Aviator", "Wayfarer"];
          const chips = items.length
            ? items
            : defaultShapes.map((t) => ({
                title: t,
                cta_link: `/eyeglasses?shape=${t.toLowerCase().replace(/\s+/g, "-")}`,
              }));
          return (
            <Fragment key={s.key}>
              <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
                <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-navy-900 sm:text-3xl">
                      {s.title || "Shop by Frame Shape"}
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      {s.subtitle || "Find the style that suits you best."}
                    </p>
                  </div>
                  <Link
                    href={safeHref(s.cta_link, "/eyeglasses")}
                    className="inline-flex items-center gap-1.5 rounded-full bg-navy-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-navy-800"
                  >
                    {s.cta_label || "View All"} <ArrowRight size={13} />
                  </Link>
                </div>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-6 sm:gap-4">
                  {chips.slice(0, 6).map((c: any, n: number) => {
                    const img = siteImgUrl(c.image_path);
                    return (
                      <Link
                        key={c.key || n}
                        href={safeHref(c.cta_link, "/eyeglasses")}
                        className="group flex flex-col items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-center transition hover:-translate-y-0.5 hover:border-navy-900 hover:bg-white hover:shadow-md"
                      >
                        <div className="flex h-14 w-full items-center justify-center overflow-hidden">
                          {img ? (
                            <StoreImage src={img} alt={c.image_alt || c.title} width={120} height={64} sizes="120px" className="h-full w-auto object-contain" />
                          ) : (
                            <ShapeSilhouette shape={c.title} />
                          )}
                        </div>
                        <span className="text-xs font-semibold text-navy-900">{c.title}</span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            </Fragment>
          );
        }

        /* ─── PREMIUM BRANDS YOU TRUST ─────────────────────────── */
        if (s.key === "brand_showcase") {
          const items = rowsOf("brand_showcase");
          const brandList = items.length
            ? items.map((b: any) => ({ name: b.title, href: safeHref(b.cta_link, `/shop?brand=${encodeURIComponent(b.title)}`), img: siteImgUrl(b.image_path) }))
            : brands.length
              ? brands.map((b) => ({ name: b.name, href: `/shop?brand=${encodeURIComponent(b.name)}`, img: null }))
              : [
                  { name: "Ray-Ban", href: "/shop?brand=Ray-Ban", img: null },
                  { name: "OAKLEY", href: "/shop?brand=Oakley", img: null },
                  { name: "fastrack", href: "/shop?brand=Fastrack", img: null },
                  { name: "essilor", href: "/lenses", img: null },
                  { name: "TITAN EYE+", href: "/shop?brand=Titan", img: null },
                  { name: "lenskart", href: "/shop?brand=Lenskart", img: null },
                  { name: "VINCENT CHASE", href: "/shop?brand=Vincent%20Chase", img: null },
                ];
          const secImg = siteImgUrl(s.image_path);
          return (
            <Fragment key={s.key}>
              <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
                <div className="grid overflow-hidden rounded-3xl border border-slate-200 shadow-sm lg:grid-cols-12">
                  {/* Left dark teal banner */}
                  <div className="relative flex flex-col justify-center bg-gradient-to-br from-[#0F2F3A] via-[#123846] to-[#0A2240] p-8 text-white lg:col-span-5">
                    {secImg && (
                      <StoreImage src={secImg} alt={s.image_alt || ""} width={800} height={600} sizes="40vw" className="absolute inset-0 h-full w-full object-cover opacity-25" />
                    )}
                    <div className="relative z-10 space-y-3">
                      <h2 className="font-display text-2xl font-extrabold uppercase leading-tight sm:text-3xl">
                        {s.title || "Premium Brands You Trust"}
                      </h2>
                      <p className="text-sm text-slate-200">
                        {s.subtitle || "International labels. Authentic products."}
                      </p>
                      <div className="pt-2">
                        <Link
                          href={safeHref(s.cta_link, "/shop")}
                          className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-navy-900 shadow-sm transition hover:bg-gold-400"
                        >
                          {s.cta_label || "Shop Now"} <ArrowRight size={13} />
                        </Link>
                      </div>
                    </div>
                  </div>
                  {/* Right white brand grid */}
                  <div className="grid grid-cols-2 place-items-center gap-4 bg-white p-6 sm:grid-cols-4 lg:col-span-7 lg:p-8">
                    {brandList.slice(0, 8).map((b, idx) => (
                      <Link
                        key={b.name + idx}
                        href={b.href}
                        className="flex h-16 w-full items-center justify-center rounded-xl border border-slate-100 bg-slate-50/50 px-3 text-center transition hover:border-navy-900/30 hover:bg-white hover:shadow-sm"
                      >
                        {b.img ? (
                          <StoreImage src={b.img} alt={b.name} width={140} height={56} sizes="140px" className="max-h-10 w-auto object-contain" />
                        ) : (
                          <span className="font-display text-sm font-extrabold tracking-tight text-navy-900">
                            {b.name}
                          </span>
                        )}
                      </Link>
                    ))}
                  </div>
                </div>
              </section>
            </Fragment>
          );
        }

        /* ─── STORES & VISION FOR ALL (Bottom 2-Column CTA Row) ─── */
        if (s.key === "stores") {
          const item = rowsOf("promo")[0] ?? {
            title: "Vision For All",
            subtitle: "Professional eye care for the whole family.",
            cta_label: "Book Eye Test",
            cta_link: "/eye-test",
          };
          const storeTitle = primaryBranch?.name
            ? `Visit Our ${primaryBranch.name} Store`
            : (s.title || "Visit Our Store");
          const storeImg = siteImgUrl(primaryBranch?.image_path) || siteImgUrl(s.image_path);
          const eyeImg = siteImgUrl(item.image_path);
          const mapHref = primaryBranch
            ? `https://maps.google.com/?q=${encodeURIComponent(`${primaryBranch.name ?? ""} ${primaryBranch.address ?? ""}`)}`
            : "/store-locator";

          return (
            <Fragment key={s.key}>
              <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
                <div className="grid gap-4 md:grid-cols-2">
                  {/* Left: Vision For All */}
                  <div className="relative flex min-h-[200px] items-center justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-sky-100 via-sky-50 to-white p-6 sm:p-8 shadow-sm">
                    {eyeImg && (
                      <StoreImage src={eyeImg} alt={item.image_alt || item.title} width={800} height={500} sizes="50vw" className="absolute inset-0 h-full w-full object-cover opacity-25" />
                    )}
                    <div className="relative z-10 max-w-[65%] space-y-2">
                      <h3 className="font-display text-xl font-extrabold uppercase text-navy-900 sm:text-2xl">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-600 sm:text-sm">
                        {item.subtitle || "Professional eye care for the whole family."}
                      </p>
                      <Link
                        href={safeHref(item.cta_link, "/eye-test")}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-navy-900 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-navy-800"
                      >
                        {item.cta_label || "Book Eye Test"} <ArrowRight size={12} />
                      </Link>
                    </div>
                    <div className="relative z-10 hidden sm:grid h-24 w-24 shrink-0 place-items-center rounded-2xl bg-white/80 text-4xl shadow-sm">
                      👨‍👩‍👧
                    </div>
                  </div>

                  {/* Right: Visit Our Store */}
                  <div className="relative flex min-h-[200px] items-center justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-amber-100 via-amber-50 to-white p-6 sm:p-8 shadow-sm">
                    {storeImg && (
                      <StoreImage src={storeImg} alt={primaryBranch?.image_alt || storeTitle} width={800} height={500} sizes="50vw" className="absolute inset-0 h-full w-full object-cover opacity-30" />
                    )}
                    <div className="relative z-10 max-w-[68%] space-y-2">
                      <h3 className="font-display text-xl font-extrabold uppercase text-navy-900 sm:text-2xl">
                        {storeTitle}
                      </h3>
                      <p className="text-xs text-slate-700 sm:text-sm">
                        {s.subtitle || primaryBranch?.address || "Wide range. Expert guidance. Personalized service."}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <a
                          href={mapHref}
                          target={primaryBranch ? "_blank" : undefined}
                          className="inline-flex items-center gap-1.5 rounded-full bg-navy-900 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-navy-800"
                        >
                          <MapPin size={12} /> {s.cta_label || "Get Directions"} <ArrowRight size={12} />
                        </a>
                        <Link
                          href="/store-locator"
                          className="inline-flex items-center gap-1 rounded-full border border-navy-900/20 bg-white/80 px-4 py-2.5 text-xs font-semibold text-navy-900 hover:bg-white transition"
                        >
                          All Stores
                        </Link>
                      </div>
                    </div>
                    {!storeImg && (
                      <div className="relative z-10 hidden sm:grid h-24 w-24 shrink-0 place-items-center rounded-2xl bg-white/80 text-4xl shadow-sm">
                        🏪
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </Fragment>
          );
        }

        /* ─── PROMO (standalone fallback if stores is hidden) ──── */
        if (s.key === "promo") {
          if (prevOf("stores") !== undefined || nextOf("stores") !== undefined) {
            return null; // already rendered inside the 2-column stores + promo row
          }
          const item = rowsOf("promo")[0] ?? {
            title: "Book an Eye Test Today",
            subtitle: "Professional eye care for you and your family at our stores.",
            cta_label: "Book Eye Test", cta_link: "/eye-test", bg_color: "from-gold-500 to-gold-600",
          };
          const img = siteImgUrl(item.image_path);
          return (
            <Fragment key={s.key}>
              <section className="mx-auto max-w-7xl section-pad">
                <div className={`relative overflow-hidden rounded-2xl bg-gradient-to-r ${item.bg_color || "from-gold-500 to-gold-600"} p-6 flex items-center justify-between flex-wrap gap-4`}>
                  {img && <StoreImage src={img} alt={item.image_alt || ""} width={800} height={800} sizes="50vw" className="absolute inset-0 h-full w-full object-cover opacity-30"/>}
                  <div className="relative"><p className="font-display text-xl font-bold text-white">{item.title}</p><p className="text-white/80 text-sm">{item.subtitle}</p></div>
                  {item.cta_label && <Link href={safeHref(item.cta_link)} className="btn-navy whitespace-nowrap relative">{item.cta_label}</Link>}
                </div>
              </section>
            </Fragment>
          );
        }

        /* ─── LEGACY / OPTIONAL STUDIO SECTIONS ────────────────── */
        if (s.key === "frame_finder") {
          const tabs = rowsOf("frame_finder");
          if (!tabs.length) return null;
          return (
            <Fragment key={s.key}>
              <section className={`bg-slate-50 ${GUT} py-10`}>
                <div className="mx-auto max-w-7xl">
                  <div className="flex items-end justify-between mb-4">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-navy-900">{s.title || "Find Your Perfect Frame"}</h2>
                      {s.subtitle && <p className="text-slate-500 mt-1 text-sm">{s.subtitle}</p>}
                    </div>
                    {s.cta_label && <Link href={safeHref(s.cta_link)} className="hidden sm:flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">{s.cta_label} <ChevronRight size={15}/></Link>}
                  </div>
                  <div className="flex gap-3 overflow-x-auto pb-2">
                    {tabs.map((t: any, idx: number) => (
                      <Link key={t.key || t.title} href={safeHref(t.cta_link)} className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition ${idx === 0 ? "bg-navy-900 text-white" : "border border-slate-200 bg-white text-slate-700 hover:border-navy-700"}`}>{t.title}</Link>
                    ))}
                  </div>
                </div>
              </section>
            </Fragment>
          );
        }

        if (s.key === "collection_banner") {
          const items = rowsOf("collection_banner");
          if (!items.length) return null;
          return <Fragment key={s.key}><PromoBentoRow items={items} /></Fragment>;
        }

        if (s.key === "lens_type") {
          const items = rowsOf("lens_type");
          const list = items.length ? items : LENS_TYPES.map(l => ({ ...l, title: l.label, subtitle: l.desc, bg_color: l.color, cta_link: `/lenses?type=${l.key}` }));
          return (
            <Fragment key={s.key}>
              <section className="bg-slate-50 section-pad">
                <div className="mx-auto max-w-7xl">
                  <div className="flex items-end justify-between mb-6">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-navy-900 sm:text-3xl">{s.title || "Smarter Vision Starts Here"}</h2>
                      {s.subtitle && <p className="text-slate-500 mt-1">{s.subtitle}</p>}
                    </div>
                    {s.cta_label && <Link href={safeHref(s.cta_link)} className="hidden sm:flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">{s.cta_label} <ChevronRight size={15}/></Link>}
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {list.map((lt: any, n: number) => {
                      const img = siteImgUrl(lt.image_path);
                      return (
                        <Link key={lt.key || n} href={safeHref(lt.cta_link)} className={`group relative overflow-hidden rounded-2xl bg-gradient-to-br ${lt.bg_color || "from-navy-800 to-navy-700"} p-4 text-white transition hover:-translate-y-1 hover:shadow-lg`}>
                          {img && <StoreImage src={img} alt={lt.image_alt || ""} width={800} height={800} sizes="50vw" className="absolute inset-0 h-full w-full object-cover opacity-30"/>}
                          <div className="relative">
                            <p className="font-semibold text-sm">{lt.title}</p>
                            <p className="text-[11px] text-white/70 mt-0.5">{lt.subtitle}</p>
                            <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-white/90">Explore <ArrowRight size={11}/></span>
                          </div>
                        </Link>);})}
                  </div>
                </div>
              </section>
            </Fragment>
          );
        }

        if (s.key === "lenses_guide") {
          const items = rowsOf("lenses_guide");
          if (!items.length) return null;
          return (
            <Fragment key={s.key}>
              <section className="bg-slate-50 section-pad">
                <div className="mx-auto max-w-7xl">
                  <div className="flex items-end justify-between mb-6">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-navy-900 sm:text-3xl">{s.title || "Lens Guide"}</h2>
                      {s.subtitle && <p className="text-slate-500 mt-1">{s.subtitle}</p>}
                    </div>
                    {s.cta_label && <Link href={safeHref(s.cta_link)} className="hidden sm:flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">{s.cta_label} <ChevronRight size={15}/></Link>}
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {items.map((g: any, n: number) => {
                      const img = siteImgUrl(g.image_path);
                      return (
                        <Link key={g.key || n} href={safeHref(g.cta_link)} className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-1 hover:border-navy-700 hover:shadow-lg">
                          <span className="mb-3 inline-flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl bg-navy-50 text-2xl">
                            {img ? <StoreImage src={img} alt={g.image_alt || ""} width={88} height={88} sizes="44px" className="h-11 w-11 rounded-xl object-cover"/> : g.icon}
                          </span>
                          <p className="font-bold text-navy-900">{g.title}</p>
                          {g.subtitle && <p className="mt-0.5 text-sm font-medium text-navy-700">{g.subtitle}</p>}
                          {g.body && <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{g.body}</p>}
                          <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-navy-700 group-hover:underline">{g.cta_label || "Learn more"} <ArrowRight size={12}/></span>
                        </Link>);})}
                  </div>
                </div>
              </section>
            </Fragment>
          );
        }

        if (s.key === "lifestyle_chip") {
          const items = rowsOf("lifestyle_chip");
          if (!items.length) return null;
          const list = items.length ? items : LIFESTYLE.map(({ l, e }) => ({ title: l, icon: e, cta_link: `/eyeglasses?lifestyle=${l.toLowerCase()}` }));
          return (
            <Fragment key={s.key}>
              <section className="mx-auto max-w-7xl section-pad">
                <div className="flex items-end justify-between mb-6">
                  <h2 className="font-display text-2xl font-bold text-navy-900 sm:text-3xl">{s.title || "Frames for Your Life"}</h2>
                  {s.cta_label && <Link href={safeHref(s.cta_link)} className="hidden sm:flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">{s.cta_label} <ChevronRight size={15}/></Link>}
                </div>
                <div className="grid grid-cols-4 gap-3 sm:grid-cols-8">
                  {list.map((c: any, n: number) => {
                    const img = siteImgUrl(c.image_path);
                    return (
                      <Link key={c.key || n} href={safeHref(c.cta_link)} className="group flex flex-col items-center gap-2 rounded-xl p-3 transition hover:bg-navy-50">
                        <div className="h-14 w-14 rounded-full bg-gradient-to-br from-navy-100 to-navy-200 flex items-center justify-center text-xl transition group-hover:scale-105 overflow-hidden">
                          {img ? <StoreImage src={img} alt={c.image_alt || ""} width={56} height={56} sizes="56px" className="h-full w-full object-cover"/> : c.icon}
                        </div>
                        <span className="text-xs font-medium text-slate-700">{c.title}</span>
                      </Link>);})}
                </div>
              </section>
            </Fragment>
          );
        }

        if (s.key === "feature_card") {
          const items = rowsOf("feature_card");
          const parents = items.filter((x: any) => !x.parent_key);
          if (!parents.length) return <Fragment key={s.key}/>;
          return (
            <Fragment key={s.key}>
              <section className="bg-slate-50 section-pad">
                <div className="mx-auto max-w-7xl grid gap-4 sm:grid-cols-2">
                  {parents.map((p: any) => {
                    const kids = items.filter((x: any) => x.parent_key === p.key);
                    const navy = p.bg_color === "navy";
                    return (
                      <div key={p.key} className={navy
                        ? "rounded-2xl bg-gradient-to-br from-navy-900 to-navy-800 p-8 text-white"
                        : "rounded-2xl bg-white p-8 shadow-sm"}>
                        <h3 className={navy ? "font-display text-2xl font-bold" : "font-display text-2xl font-bold text-navy-900"}>{p.title}</h3>
                        <p className={navy ? "mt-2 text-slate-300 text-sm" : "mt-1 text-slate-500 text-sm"}>{p.subtitle}</p>
                        {navy ? (
                          <ul className="mt-4 space-y-2 text-sm text-slate-300">
                            {kids.map((k: any) => <li key={k.key} className="flex items-center gap-2">✓ {k.title}</li>)}
                          </ul>
                        ) : (
                          <div className="mt-5 grid grid-cols-3 gap-3 text-center text-sm">
                            {kids.map((k: any) => {
                              const img = siteImgUrl(k.image_path);
                              return (
                                <Link key={k.key} href={safeHref(k.cta_link)} className="group rounded-xl border border-slate-100 p-3 hover:border-gold-400 transition">
                                  <div className="text-2xl mb-1">{img ? <StoreImage src={img} alt={k.image_alt || ""} width={64} height={64} sizes="32px" className="mx-auto h-8 w-8 rounded-lg object-cover"/> : k.icon}</div>
                                  <span className="text-xs font-medium text-slate-700">{k.title}</span>
                                </Link>);})}
                          </div>
                        )}
                        {p.cta_label && <Link href={safeHref(p.cta_link)} className="btn-gold mt-5 w-full">{p.cta_label}</Link>}
                      </div>);})}
                </div>
              </section>
            </Fragment>
          );
        }

        if (s.key === "top_sunglasses") {
          if (!sunBest.length) return null;
          return (
            <Fragment key={s.key}>
              <section className="bg-slate-50 section-pad">
                <div className="mx-auto max-w-7xl">
                  <div className="flex items-end justify-between mb-6">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-navy-900 sm:text-3xl">{s.title || "Top Sunglasses"}</h2>
                      {s.subtitle && <p className="text-slate-500 mt-1">{s.subtitle}</p>}
                    </div>
                    {s.cta_label && <Link href={safeHref(s.cta_link)} className="hidden sm:flex items-center gap-1 text-sm font-semibold text-navy-700">{s.cta_label} <ChevronRight size={15}/></Link>}
                  </div>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">{sunBest.slice(0, 4).map(p => <ProductCard key={p.id} p={p}/>)}</div>
                </div>
              </section>
            </Fragment>
          );
        }

        if (s.key === "ugc") {
          const tiles = rowsOf("ugc");
          const showUs = tiles.find((t: any) => t.key === "show_us");
          const manual = tiles.filter((t: any) => t.key !== "show_us");
          const useReviews = ugc.length > 0;
          if (!useReviews && !manual.length) return null;
          return (
            <Fragment key={s.key}>
              <section className="mx-auto max-w-7xl section-pad">
                <div className="flex items-end justify-between mb-6">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-navy-900 sm:text-3xl">{s.title || "Looks We Love From You"}</h2>
                    {s.subtitle && <p className="text-slate-500 mt-1">{s.subtitle}</p>}
                  </div>
                  <a href={igHref(site.instagram) || "https://instagram.com"} target="_blank" className="hidden sm:flex items-center gap-1 text-sm font-semibold text-navy-700">📸 Instagram</a>
                </div>
                <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
                  {useReviews
                    ? ugc.map((r: any) => {
                        const url = imgUrl(r.images?.[0]) || (r.product?.visible ? imgUrl(r.product?.images?.[0]) : null);
                        const pname = r.product ? [r.product.brand, r.product.model].filter(Boolean).join(" ") : "";
                        return (
                          <figure key={r.id} className="w-72 shrink-0 snap-start overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-[0_2px_8px_rgba(10,34,64,.06)]">
                            <div className="aspect-[4/3] bg-gradient-to-br from-slate-50 to-white">
                              {url ? <StoreImage src={url} alt={`Review by ${r.reviewer_name}`} width={500} height={500} sizes="20vw" className="h-full w-full object-cover"/>
                                : <div className="flex h-full items-center justify-center text-4xl">👓</div>}
                            </div>
                            <figcaption className="p-4">
                              <div className="flex gap-0.5 text-gold-500" aria-label={`${r.rating} out of 5 stars`}>
                                {[1,2,3,4,5].map(n => <span key={n} className={n <= r.rating ? "" : "text-slate-200"}>★</span>)}
                              </div>
                              {r.body && <p className="mt-2 line-clamp-3 text-sm text-slate-600">&ldquo;{r.body}&rdquo;</p>}
                              <p className="mt-2.5 truncate text-xs font-semibold text-navy-900">{r.reviewer_name}{pname && ` · ${pname}`}</p>
                            </figcaption>
                          </figure>);})
                    : manual.map((t: any) => {
                        const img = siteImgUrl(t.image_path);
                        return (
                          <figure key={t.key} className="w-72 shrink-0 snap-start overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-[0_2px_8px_rgba(10,34,64,.06)]">
                            <div className="aspect-[4/3] bg-gradient-to-br from-slate-50 to-white">
                              {img ? <StoreImage src={img} alt={t.image_alt || t.title} width={500} height={500} sizes="20vw" className="h-full w-full object-cover"/>
                                : <div className="flex h-full items-center justify-center text-4xl">{t.icon || "👓"}</div>}
                            </div>
                            <figcaption className="p-4">
                              <p className="text-sm font-semibold text-navy-900">{t.title}</p>
                              {t.subtitle && <p className="mt-1 text-xs text-slate-500">{t.subtitle}</p>}
                            </figcaption>
                          </figure>);})}
                  {showUs && (
                    <figure className="w-72 shrink-0 snap-start overflow-hidden rounded-2xl border border-slate-100 bg-gradient-to-br from-navy-900 to-navy-800 p-6 text-white shadow-[0_2px_8px_rgba(10,34,64,.06)] flex flex-col justify-center">
                      <div className="text-3xl mb-2">{siteImgUrl(showUs.image_path) ? <StoreImage src={siteImgUrl(showUs.image_path)!} alt="" width={96} height={96} sizes="48px" className="h-12 w-12 rounded-xl object-cover"/> : showUs.icon}</div>
                      <p className="font-display text-lg font-bold">{showUs.title}</p>
                      {showUs.subtitle && <p className="mt-1 text-sm text-slate-300">{showUs.subtitle}</p>}
                    </figure>)}
                </div>
              </section>
            </Fragment>
          );
        }

        if (s.key === "whatsapp_cta") {
          const item = rowsOf("whatsapp_cta")[0] ?? { title: "Chat on WhatsApp", icon: "💬", cta_link: waHref(site.whatsappNumber) };
          return (
            <Fragment key={s.key}>
              <a href={safeHref(item.cta_link, waHref(site.whatsappNumber) || "/contact")} target="_blank" rel="noopener"
                className="fixed bottom-20 right-6 z-40 flex items-center gap-2 rounded-full bg-emerald-500 px-5 py-3 text-sm font-semibold text-white shadow-xl hover:bg-emerald-600 transition hover:-translate-y-0.5 lg:bottom-6">
                <MessageCircle size={16} /> {item.title}
              </a>
            </Fragment>
          );
        }

        return null;
      });
        if (!preview) return blocks;
        return blocks.flatMap((el: any, i: number) => {
          const s = renderable[i];
          const off = hiddenSections.has(s.key);
          const inactive = inactiveBySection.get(s.key) ?? [];
          if (!off && !inactive.length) return [el];
          return [
            <PreviewMarker key={`${s.key}__preview`} off={off} label={s.key} inactive={inactive} />,
            el,
          ];
        });
      })()}
      <Footer />
    </div>
  );
}
