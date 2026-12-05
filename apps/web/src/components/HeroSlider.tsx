"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Heart } from "lucide-react";
import { safeHref } from "@/lib/href";
import { StoreImage } from "./StoreImage";

export type HeroSlide = {
  key?: string;
  badge?: string;
  title: string;
  subtitle?: string;
  image?: string | null;
  imageAlt?: string;
  videoUrl?: string | null;
  ctaLabel?: string;
  ctaLink?: string;
  cta2Label?: string;
  cta2Link?: string;
  features?: { icon?: string; title?: string }[];
  cornerTitle?: string;
  cornerSubtitle?: string;
};

/** CMS-authored hero. One row is a static banner; multiple active rows rotate. */
export function HeroSlider({ slides }: { slides: HeroSlide[] }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (slides.length < 2) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % slides.length), 7000);
    return () => clearInterval(timer);
  }, [slides.length]);
  const s = slides[index] ?? slides[0];
  if (!s) return null;

  const prev = () => setIndex((i) => (i - 1 + slides.length) % slides.length);
  const next = () => setIndex((i) => (i + 1) % slides.length);

  return (
    <section className="relative overflow-hidden bg-gradient-to-r from-[#D9EFFA] via-[#EDF7FC] to-[#FEF3C7]">
      {/* Subtle decorative background shapes matching the editorial banner */}
      <div className="pointer-events-none absolute -right-16 -top-16 h-96 w-96 rounded-full bg-amber-300/35 blur-2xl" aria-hidden />
      <div className="pointer-events-none absolute -left-16 bottom-0 h-72 w-72 rounded-full bg-sky-200/60 blur-2xl" aria-hidden />

      {s.videoUrl && (
        <video src={s.videoUrl} autoPlay muted loop playsInline
          className="absolute inset-0 h-full w-full object-cover opacity-25" aria-hidden />
      )}

      <div className="relative z-10 mx-auto grid max-w-7xl items-center gap-8 px-6 py-10 sm:px-10 sm:py-14 lg:grid-cols-12 lg:py-16">
        {/* Left copy */}
        <div className="space-y-4 lg:col-span-6 animate-slide-up">
          {s.badge && (
            <span className="inline-block rounded-full bg-navy-900/10 px-3 py-1 text-xs font-bold uppercase tracking-widest text-navy-900">
              {s.badge}
            </span>
          )}
          <h1 className="font-display text-4xl font-extrabold uppercase leading-[1.05] tracking-tight text-navy-900 whitespace-pre-line sm:text-5xl lg:text-[54px]">
            {s.title}
          </h1>
          {s.subtitle && (
            <p className="max-w-lg whitespace-pre-line text-base font-medium text-slate-700 sm:text-lg">
              {s.subtitle}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {s.ctaLabel && (
              <Link href={safeHref(s.ctaLink, "/eyeglasses")}
                className="inline-flex items-center gap-2 rounded-full bg-navy-900 px-6 py-3 text-xs font-bold uppercase tracking-wider text-white shadow-md transition hover:bg-navy-800 active:scale-[.98]">
                {s.ctaLabel} <ArrowRight size={14} />
              </Link>
            )}
            {s.cta2Label && (
              <Link href={safeHref(s.cta2Link, "/eye-test")}
                className="inline-flex items-center gap-2 rounded-full border-2 border-navy-900/20 bg-white/80 px-6 py-2.5 text-xs font-bold uppercase tracking-wider text-navy-900 backdrop-blur-sm transition hover:border-navy-900 hover:bg-white">
                {s.cta2Label}
              </Link>
            )}
          </div>
          {!!s.features?.length && (
            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-2 text-xs font-medium text-slate-600">
              {s.features.map((f, n) => (
                <span key={n} className="flex items-center gap-1.5">
                  <span>{f.icon}</span>
                  <span>{f.title}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Right visual + handwritten accent */}
        <div className="relative flex items-center justify-center lg:col-span-6">
          <div className="relative w-full max-w-xl">
            {s.image ? (
              <div className="relative overflow-hidden rounded-3xl shadow-xl ring-1 ring-white/60 aspect-[16/10] bg-white/40">
                <StoreImage
                  src={s.image}
                  alt={s.imageAlt || s.title}
                  width={1200}
                  height={750}
                  priority
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  className="h-full w-full object-cover"
                />
              </div>
            ) : (
              <div className="relative flex aspect-[16/10] items-center justify-center overflow-hidden rounded-3xl bg-gradient-to-br from-amber-300/70 via-amber-200/50 to-sky-200/70 p-8 shadow-inner ring-1 ring-white/70">
                <svg viewBox="0 0 360 160" className="w-72 sm:w-80 text-navy-900 drop-shadow-md" fill="none" aria-hidden="true">
                  <rect x="28" y="42" width="122" height="76" rx="34" fill="#fff" fillOpacity="0.85" stroke="currentColor" strokeWidth="8" />
                  <rect x="210" y="42" width="122" height="76" rx="34" fill="#fff" fillOpacity="0.85" stroke="currentColor" strokeWidth="8" />
                  <path d="M150 74C162 60 198 60 210 74" stroke="currentColor" strokeWidth="8" strokeLinecap="round" />
                  <path d="M12 68H28M332 68H348" stroke="currentColor" strokeWidth="8" strokeLinecap="round" />
                  <circle cx="70" cy="68" r="10" fill="#38BDF8" fillOpacity="0.25" />
                  <circle cx="252" cy="68" r="10" fill="#38BDF8" fillOpacity="0.25" />
                </svg>
              </div>
            )}

            {(s.cornerTitle || s.cornerSubtitle) && (
              <div className="mt-3 flex items-center justify-end gap-2 text-right lg:absolute lg:-right-2 lg:top-6 lg:mt-0 lg:rounded-2xl lg:bg-white/90 lg:px-4 lg:py-2.5 lg:shadow-md lg:backdrop-blur-sm">
                <div>
                  <p className="font-display text-sm font-bold italic leading-tight text-navy-900 sm:text-base">
                    {s.cornerTitle}
                  </p>
                  {s.cornerSubtitle && (
                    <p className="font-display text-xs font-semibold italic text-slate-600 sm:text-sm">
                      {s.cornerSubtitle}
                    </p>
                  )}
                </div>
                <Heart size={16} className="shrink-0 text-amber-500 fill-amber-400/30" />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Carousel arrows & dots */}
      {slides.length > 1 && (
        <>
          <button
            type="button"
            onClick={prev}
            aria-label="Previous slide"
            className="absolute left-3 top-1/2 z-20 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-navy-900 shadow-md transition hover:bg-white sm:left-5"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="Next slide"
            className="absolute right-3 top-1/2 z-20 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-navy-900 shadow-md transition hover:bg-white sm:right-5"
          >
            <ChevronRight size={18} />
          </button>
          <div className="absolute bottom-3.5 left-1/2 z-20 flex -translate-x-1/2 gap-1.5" aria-label="Hero slides">
            {slides.map((slide, n) => (
              <button
                key={slide.key || n}
                type="button"
                aria-label={`Show slide ${n + 1}`}
                onClick={() => setIndex(n)}
                className={`h-2 rounded-full transition-all ${n === index ? "w-6 bg-navy-900" : "w-2 bg-navy-900/30 hover:bg-navy-900/60"}`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
