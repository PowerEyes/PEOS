import Link from "next/link";
import { redirect } from "next/navigation";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import LogoutButton from "./logout-button";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: { subscribed?: string; onboarding?: string };
}) {
  const session = await getSiteSession();
  if (!session) redirect("/auth/login?next=/dashboard");

  const erpUrl = (process.env.NEXT_PUBLIC_ERP_URL || "").replace(/\/$/, "");
  const orgId = session.primaryOrganisationId;
  const admin = createAdminClient();

  const { data: org } = orgId
    ? await admin.from("organizations").select("*").eq("id", orgId).maybeSingle()
    : { data: null };

  const [{ data: subscription }, branches, customers, sales] = await Promise.all([
    orgId
      ? admin
          .from("org_subscriptions")
          .select("id,status,current_period_end,billing_plans(name)")
          .eq("org_id", orgId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    orgId ? admin.from("branches").select("id").eq("org_id", orgId) : Promise.resolve({ data: [] }),
    orgId ? admin.from("customers").select("id").eq("org_id", orgId) : Promise.resolve({ data: [] }),
    orgId ? admin.from("sales").select("id").eq("org_id", orgId) : Promise.resolve({ data: [] }),
  ]);

  const stats = [
    { label: "Branches", value: branches.data?.length || 0 },
    { label: "Customers", value: customers.data?.length || 0 },
    { label: "Orders", value: sales.data?.length || 0 },
  ];

  return (
    <div className="min-h-screen bg-navy-50 py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex justify-between items-start">
          <div>
            <h1 className="text-3xl font-bold text-navy-900">Welcome back</h1>
            <p className="text-slate-600">
              {org?.name || session.user.email} · {session.user.email}
            </p>
          </div>
          <LogoutButton />
        </div>

        {(() => {
          const st = (subscription as any)?.status as string | undefined;
          const end = org?.trial_ends_at ? new Date(org.trial_ends_at) : null;
          const days = end ? Math.ceil((end.getTime() - Date.now()) / 864e5) : null;
          const msg = st === "trialing" && days != null ? (days > 0 ? `Your free trial ends in ${days} day${days === 1 ? "" : "s"}.` : "Your free trial ends today.")
            : st === "expired" ? "Your trial has ended. Your data is safe — choose a plan to keep working."
            : st === "past_due" || st === "grace" ? "Your last payment did not go through. Pay the open invoice to avoid a pause."
            : null;
          return msg ? (
            <div role="status" className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 flex flex-wrap justify-between items-center gap-3">
              <span className="text-sm">{msg}</span>
              <a href={`${erpUrl}/subscription`} className="px-4 py-2 bg-navy-900 text-white rounded-lg text-sm">Choose or pay for a plan</a>
            </div>) : null;
        })()}

        {session.requiresOnboarding && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-4 flex justify-between items-center gap-4">
            <span className="text-sm">Finish setting up your business to unlock the ERP.</span>
            <Link href="/onboarding" className="underline font-medium text-sm">
              Complete onboarding
            </Link>
          </div>
        )}

        <div className="grid md:grid-cols-3 gap-6">
          {stats.map((s) => (
            <div key={s.label} className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
              <p className="text-sm text-slate-600">{s.label}</p>
              <p className="text-3xl font-bold text-navy-900 mt-2">{s.value}</p>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <h2 className="text-lg font-bold text-navy-900 mb-4">Your account</h2>
          <dl className="grid md:grid-cols-2 gap-y-4 gap-x-8 text-sm">
            {[
              ["Organisation", org?.name || "—"],
              ["Plan", (subscription as any)?.billing_plans?.name || "—"],
              ["Subscription status", subscription?.status || "none"],
              ["Trial ends", org?.trial_ends_at ? new Date(org.trial_ends_at).toLocaleDateString("en-IN") : "—"],
              ["GSTIN", org?.gstin || "—"],
              ["City", org?.city || "—"],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between border-b border-slate-100 pb-2">
                <dt className="text-slate-600">{label}</dt>
                <dd className="font-medium text-navy-900">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6 flex gap-3">
            <a href={`${erpUrl}/subscription`} className="px-4 py-2 bg-navy-900 text-white rounded-lg text-sm">
              Manage subscription
            </a>
            <a
              href={erpUrl}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm text-slate-700"
            >
              Open ERP
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
