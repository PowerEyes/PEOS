import Link from "next/link";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { supabaseFresh } from "@/lib/supabase/server";
import { getOrgId } from "@/lib/tenant";
import { getPage } from "@/lib/pages";
import { getStoreName } from "@/lib/site";
import { safeHref } from "@/lib/href";
import { ArrowRight } from "lucide-react";

export const revalidate = 0;

type Copy = Record<string, any>;

function text(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export default async function ServicesPage() {
  const [org, page, storeName] = await Promise.all([
    getOrgId(),
    getPage("clinical-services"),
    getStoreName(),
  ]);

  const { data } = await supabaseFresh()
    .from("clinical_services")
    .select("id,slug,title,category,short_description,icon")
    .eq("org_id", org)
    .eq("is_active", true)
    .order("display_order");

  // All public copy comes from the ERP > Website > Pages & Guides record
  // `clinical-services`; these defaults only keep a fresh environment readable
  // before the seed migration runs.
  const body: Copy = (page?.body ?? {}) as Copy;
  const booking: Copy = (body.booking ?? {}) as Copy;
  const eyebrow = text(body.eyebrow, `${storeName} Clinical Care`);
  const title = text(page?.title, "Clinical Services");
  const intro = text(
    body.intro ?? page?.subtitle,
    "Explore our eye examinations, assessments and follow-up services. Book an appointment to discuss the service that best fits your needs.",
  );
  const homeLabel = text(body.homeLabel, "Clinical Care");
  const storeLabel = text(body.storeLinkLabel, "Optical Store");
  const empty = text(body.empty, "No clinical services are currently available. Please contact our clinic.");
  const explore = text(body.exploreLabel, "Explore");
  const bookingTitle = text(booking.title ?? body.booking_title, "Ready to book?");
  const bookingText = text(booking.text ?? body.booking_text, "Choose your preferred appointment and branch.");
  const bookingLabel = text(booking.label ?? body.booking_label, "Book an examination");
  // /eye-test/booking is a legacy link (the booking form lives on /eye-test).
  const bookingHrefRaw = safeHref(booking.href ?? body.booking_href, "/eye-test");
  const bookingHref = bookingHrefRaw === "/eye-test/booking" ? "/eye-test" : bookingHrefRaw;

  return (
    <>
      <Header />
      <div className="border-b bg-slate-50 px-4 py-3">
        <nav className="mx-auto max-w-7xl flex gap-3 text-sm">
          <Link href="/">{homeLabel}</Link>
          <span>/</span>
          <span className="font-semibold">{title}</span>
          <Link className="ml-auto" href="/store">{storeLabel}</Link>
        </nav>
      </div>
      <main className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="max-w-2xl">
          <p className="font-semibold uppercase tracking-widest text-teal-700">{eyebrow}</p>
          <h1 className="mt-2 text-4xl font-bold">{title}</h1>
          <p className="mt-4 text-slate-600">{intro}</p>
        </div>
        <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(data ?? []).map((s: any) => (
            <Link
              key={s.id}
              href={`/clinical-services/${s.slug}`}
              className="group rounded-2xl border p-5 transition hover:border-teal-300 hover:shadow-lg"
            >
              <div className="grid h-12 w-12 place-items-center rounded-xl bg-teal-50 text-2xl">{s.icon}</div>
              <p className="mt-4 text-xs uppercase tracking-wide text-teal-700">{s.category}</p>
              <h2 className="mt-1 text-xl font-bold">{s.title}</h2>
              <p className="mt-2 text-sm text-slate-600">{s.short_description}</p>
              <span className="mt-4 inline-flex items-center gap-1 font-semibold text-navy-800">
                {explore} <ArrowRight size={15} />
              </span>
            </Link>
          ))}
        </div>
        {!data?.length && (
          <div className="mt-6 rounded-xl bg-slate-50 p-6">{empty}</div>
        )}
        <div className="mt-10 rounded-2xl bg-navy-900 p-6 text-white">
          <h2 className="text-2xl font-bold">{bookingTitle}</h2>
          <p className="mt-2 text-slate-300">{bookingText}</p>
          <Link href={bookingHref} className="mt-4 inline-flex rounded-xl bg-white px-5 py-3 font-semibold text-navy-900">
            {bookingLabel}
          </Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
