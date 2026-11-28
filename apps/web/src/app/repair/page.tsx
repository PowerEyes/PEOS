import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { getOrgId, serviceDb } from "@/lib/tenant";
import { RegisterRepairForm } from "../my/repairs/new/register-form";

export const metadata = { title: "Register a Repair — No login needed" };
export const dynamic = "force-dynamic";

export default async function PublicRepairPage() {
  let branches: { id: string; name: string; address: string | null }[] = [];
  let unavailable = "";

  try {
    const orgId = await getOrgId();
    const { data, error } = await serviceDb().from("branches")
      .select("id, name, address")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("name");
    if (error) throw error;
    branches = (data ?? []) as typeof branches;
  } catch {
    unavailable = "We couldn't load drop-off branches right now. Please try again in a moment.";
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Header />
      <main className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
        <div className="relative mb-6 overflow-hidden rounded-2xl bg-gradient-to-r from-slate-800 to-navy-800 px-8 py-8 text-white">
          <h1 className="text-3xl font-extrabold">REGISTER A REPAIR</h1>
          <p className="mt-1 text-slate-300">
            Broken frame? Scratched lens? Tell us what happened and we&apos;ll open a service ticket for you —
            <b className="text-white"> no account or sign-in needed.</b>
          </p>
          <div className="absolute right-8 top-5 text-5xl opacity-20">🛠️</div>
        </div>

        {unavailable ? (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center text-sm text-rose-700">
            {unavailable}
          </div>
        ) : branches.length === 0 ? (
          <div className="rounded-2xl border border-slate-100 bg-white p-8 text-center text-sm text-slate-600">
            This store hasn&apos;t enabled any drop-off branches yet. Please{" "}
            <a href="/contact" className="font-semibold text-navy-700 underline">contact us</a> to arrange a repair.
          </div>
        ) : (
          <RegisterRepairForm branches={branches} publicMode />
        )}

        <p className="mt-4 text-center text-xs text-slate-400">
          Already have an account? <a href="/login?next=/my/repairs" className="font-semibold text-navy-700 underline">Sign in</a>
          {" "}to track repairs and view your service history.
        </p>
      </main>
      <Footer />
    </div>
  );
}
