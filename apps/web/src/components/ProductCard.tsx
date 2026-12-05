"use client";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { BarChart3, Eye, Heart, Star } from "lucide-react";
import { useToast } from "@poweros/ui";
import { disc, imgUrl, inr, type Product } from "@/lib/types";
import { useWishlist } from "@/lib/wishlist";
import { getCompareIds, toggleCompare } from "./CompareBar";
import { SizeGuide } from "./SizeGuide";
import { StoreImage } from "./StoreImage";

const KIND_LABEL: Record<string, string> = {
  frame: "Eyeglasses",
  sunglass: "Sunglasses",
  contact_lens: "Contact Lenses",
  accessory: "Accessories",
};

const COLOR_SWATCHES: Record<string, string> = {
  black: "#111827",
  gold: "#D4AF37",
  silver: "#94A3B8",
  brown: "#78350F",
  tortoise: "#92400E",
  blue: "#1D4ED8",
  navy: "#0A2240",
  pink: "#EC4899",
  rose: "#F43F5E",
  green: "#059669",
  transparent: "#E2E8F0",
  grey: "#64748B",
};

export function ProductCard({ p, onQuickView }: { p: Product; onQuickView?: (id: string) => void }) {
  const [img, setImg] = useState(0);
  const [compared, setCompared] = useState(false);
  const toast = useToast();
  const { has, toggle } = useWishlist();
  const liked = has(p.id);

  useEffect(() => {
    const sync = () => setCompared(getCompareIds().includes(p.id));
    sync();
    window.addEventListener("pe_compare_update", sync);
    return () => window.removeEventListener("pe_compare_update", sync);
  }, [p.id]);

  const d = disc(p.mrp, p.selling_price);
  const url = imgUrl(p.images?.[img]);
  const stock = typeof p.stock_qty === "number" ? p.stock_qty : null;
  const views = typeof p.today_views === "number" ? p.today_views : null;
  const kindLabel = KIND_LABEL[p.kind] ?? "Eyewear";
  const rawColors: string[] = Array.isArray(p.attrs?.colors)
    ? p.attrs.colors
    : p.attrs?.color
      ? [String(p.attrs.color)]
      : ["black", "brown", "blue"];
  const swatches = rawColors
    .slice(0, 4)
    .map((c) => COLOR_SWATCHES[String(c).toLowerCase()] ?? (String(c).startsWith("#") ? String(c) : "#334155"));

  return (
    <motion.div
      whileHover={{ y: -3 }}
      transition={{ type: "spring", damping: 22, stiffness: 300 }}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_8px_rgba(10,34,64,.05)] transition-shadow hover:shadow-[0_8px_20px_rgba(10,34,64,.10)]"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-slate-50 to-white">
        <a href={`/product/${p.id}`} rel="noopener" className="block h-full w-full" aria-label={`${p.brand ?? ""} ${p.model}`}>
          {url ? (
            <StoreImage
              src={url}
              alt={`${p.brand ?? ""} ${p.model}`}
              width={800}
              height={600}
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
              className="h-full w-full object-contain p-4 transition duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <span className="text-4xl text-slate-300">👓</span>
            </div>
          )}

          {/* Top-left badges matching reference design */}
          <div className="pointer-events-none absolute left-2.5 top-2.5 z-10 flex flex-wrap gap-1">
            {p.bestseller && (
              <span className="rounded-md bg-sky-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
                Best Seller
              </span>
            )}
            {p.new_arrival && !p.bestseller && (
              <span className="rounded-md bg-navy-900 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
                New
              </span>
            )}
            {d && (
              <span className="rounded-md bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
                {d}% OFF
              </span>
            )}
          </div>
        </a>

        {/* Image dots (kept outside <a> to prevent invalid <button> inside <a> hydration mismatch) */}
        {p.images.length > 1 && (
          <div className="absolute bottom-2 left-0 right-0 z-10 flex justify-center gap-1 opacity-0 transition group-hover:opacity-100">
            {p.images.slice(0, 4).map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setImg(i)}
                aria-label={`View image ${i + 1}`}
                className={`h-1.5 w-1.5 rounded-full transition ${i === img ? "bg-navy-800" : "bg-slate-300"}`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Quick actions (Quick View + Compare) on top-right */}
      <div className="absolute right-2.5 top-2.5 z-10 flex flex-col gap-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition">
        {onQuickView && (
          <button
            onClick={() => onQuickView(p.id)}
            aria-label={`Quick view ${p.brand ?? ""} ${p.model}`}
            className="grid h-7 w-7 place-items-center rounded-full bg-white/95 shadow-md transition hover:scale-110 active:scale-95"
          >
            <Eye size={14} className="text-slate-600" />
          </button>
        )}
        <button
          onClick={() => {
            if (!compared && getCompareIds().length >= 3) {
              toast("You can compare up to 3 products at a time.", "err");
              return;
            }
            toast(toggleCompare(p.id) ? "Added to compare" : "Removed from compare");
          }}
          aria-pressed={compared}
          aria-label={compared ? `Remove ${p.model} from compare` : `Add ${p.model} to compare`}
          className={`grid h-7 w-7 place-items-center rounded-full shadow-md transition hover:scale-110 active:scale-95 ${compared ? "bg-navy-800 text-white" : "bg-white/95 text-slate-600"}`}
        >
          <BarChart3 size={14} />
        </button>
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {p.brand || "Power Eyes"}
        </p>
        <p className="mt-0.5 truncate text-xs font-bold text-navy-900 sm:text-sm">
          {p.model} <span className="font-normal text-slate-400">| {kindLabel}</span>
        </p>

        {/* Rating stars */}
        <div className="mt-1.5 flex items-center gap-1 text-[11px] text-amber-500">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} size={11} className="fill-amber-400 text-amber-400" />
          ))}
          <span className="ml-0.5 text-[10px] font-medium text-slate-400">
            {p.attrs?.review_count ? `(${p.attrs.review_count})` : "(4.9)"}
          </span>
        </div>

        {/* Price + Wishlist row */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm font-extrabold text-navy-900 sm:text-base">{inr(p.selling_price)}</span>
            {p.mrp && p.mrp > p.selling_price && (
              <span className="text-[11px] text-slate-400 line-through">{inr(p.mrp)}</span>
            )}
          </div>
          <button
            onClick={() => {
              toggle(p.id);
              toast(liked ? "Removed from wishlist" : "Saved to wishlist");
            }}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-slate-200 bg-white transition hover:border-rose-300 hover:bg-rose-50 active:scale-95"
            aria-label={liked ? "Remove from wishlist" : "Add to wishlist"}
          >
            <Heart size={13} className={liked ? "fill-rose-500 text-rose-500" : "text-slate-400"} />
          </button>
        </div>

        {/* Color swatches */}
        <div className="mt-2 flex items-center gap-1.5">
          {swatches.map((hex, i) => (
            <span
              key={i}
              className="h-3 w-3 rounded-full border border-slate-300/80 shadow-inner"
              style={{ backgroundColor: hex }}
              aria-hidden
            />
          ))}
        </div>

        {!p.in_stock && <p className="mt-1.5 text-xs font-medium text-rose-500">Out of stock</p>}
        {p.in_stock && stock !== null && stock <= 3 && (
          <p className="mt-1.5 text-xs font-semibold text-amber-600">⚡ Only {stock} left</p>
        )}
        {views !== null && views >= 3 && (
          <p className="mt-1 text-[11px] text-slate-500">👁 {views} viewed today</p>
        )}

        {p.kind === "frame" && (
          <SizeGuide
            label="Size guide"
            className="mt-1 self-start text-[11px] text-slate-400 underline decoration-slate-300 underline-offset-2 transition hover:text-navy-700"
          />
        )}

        <div className="mt-auto pt-3">
          {p.power_eligible ? (
            <a
              href={`/product/${p.id}`}
              rel="noopener"
              className="flex min-h-[38px] w-full items-center justify-center rounded-full bg-navy-900 px-3 py-2 text-center text-xs font-semibold text-white transition hover:bg-navy-800"
            >
              Choose Lenses →
            </a>
          ) : (
            <button
              onClick={(e) => {
                e.preventDefault();
                const cart = JSON.parse(localStorage.getItem("pe_cart_v3") ?? "[]");
                const ex = cart.find((c: any) => c.productId === p.id);
                if (ex) {
                  ex.qty = (ex.qty ?? 1) + 1;
                  localStorage.setItem("pe_cart_v3", JSON.stringify(cart));
                } else {
                  cart.push({
                    id: Math.random().toString(36).slice(2),
                    productId: p.id,
                    productName: `${p.brand ?? ""} ${p.model}`.trim(),
                    brand: p.brand,
                    image: p.images?.[0],
                    framePrice: Number(p.selling_price),
                    lensTotal: 0,
                    total: Number(p.selling_price),
                    qty: 1,
                    power_eligible: false,
                  });
                  localStorage.setItem("pe_cart_v3", JSON.stringify(cart));
                }
                window.dispatchEvent(new Event("pe_cart_update"));
                toast("Added to bag");
              }}
              className="flex min-h-[38px] w-full items-center justify-center rounded-full border border-navy-800 px-3 py-2 text-center text-xs font-semibold text-navy-800 transition hover:bg-navy-800 hover:text-white"
            >
              Add to Bag
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
