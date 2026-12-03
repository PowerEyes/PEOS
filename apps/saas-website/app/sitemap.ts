import type { MetadataRoute } from "next";
import { HELP_ARTICLES } from "@/lib/help-articles";
export default function sitemap(): MetadataRoute.Sitemap {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  return ["", "/pricing", "/features", "/security", "/how-it-works", "/help", ...HELP_ARTICLES.map((a) => `/help/${a.slug}`), "/contact", "/terms", "/privacy", "/refund-policy"].map((p) => ({ url: `${base}${p}`, changeFrequency: "monthly" as const, priority: p === "" ? 1 : 0.6 }));
}
