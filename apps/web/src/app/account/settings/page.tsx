import Link from "next/link";
import { redirect } from "next/navigation";
import { Breadcrumb } from "@/components/Breadcrumb";
import { Footer } from "@/components/Footer";
import { supabaseServer } from "@/lib/supabase/server";
import { getOrgId } from "@/lib/tenant";
import { LogoutAllButton, PrivacyRequestForm } from "./_components/SecurityActions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account & Security", robots: { index: false, follow: false } };

/** P13 — authenticated account/security section, reachable at /account/settings. */
export default async function AccountSettingsPage() {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login");

  const { data: customer } = await sb.from("customers")
    .select("phone, full_name")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  let orgId: string | null = null;
  try { orgId = await getOrgId(); } catch { /* tenant not configured; intake will report pending */ }

  const emailVerified = Boolean((user as any).email_confirmed_at);
  const phoneVerified = Boolean((user as any).phone_confirmed_at);

  return (
    <div className="min-h-screen bg-slate-50">
      <Breadcrumb strip items={[{ label: "Account & Security" }]} />
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        <div className="rounded-3xl bg-gradient-to-r from-navy-900 to-navy-700 p-7 text-white">
          <p className="text-xs font-semibold uppercase tracking-wider text-gold-400">Vision ID</p>
          <h1 className="font-display text-3xl font-bold">Account &amp; Security</h1>
          <p className="mt-1 text-sm text-slate-300">Review how you sign in, manage your contacts and request access to your data.</p>
          <Link href="/my" className="mt-4 inline-flex rounded-full border border-white/30 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10">← Back to my account</Link>
        </div>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="font-display text-lg font-bold text-navy-900">Sessions</h2>
          <p className="mt-2 text-sm text-slate-600">
            An active-session list will appear here when session inventory is available on this storefront. No device list is shown until it can be read reliably.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <LogoutAllButton />
            <span className="text-xs text-slate-500">Signs out every device where you are signed in.</span>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="font-display text-lg font-bold text-navy-900">Verified contacts</h2>
          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3">
              <span className="text-sm text-slate-700">Email: <b>{user.email ?? "Not on file"}</b></span>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${emailVerified ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                {emailVerified ? "Verified" : "Not verified"}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3">
              <span className="text-sm text-slate-700">Phone: <b>{customer?.phone ?? "Not on file"}</b></span>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${phoneVerified ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                {phoneVerified ? "Verified" : "Verification not recorded"}
              </span>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-500">Contact changes and verification are handled through your account profile or with the store.</p>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="font-display text-lg font-bold text-navy-900">Multi-factor authentication</h2>
          <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            Disabled pending. MFA enrolment is not available in this storefront yet; no second factor is active on this account.
          </p>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="font-display text-lg font-bold text-navy-900">Privacy, export and closure requests</h2>
          <p className="mt-2 text-sm text-slate-600">
            Use this form to ask for a copy of your data, a correction or an account closure review. Requests are handled by the store; closure is reviewed against applicable record-retention duties.
          </p>
          <div className="mt-4"><PrivacyRequestForm orgId={orgId} /></div>
        </section>
      </div>
      <Footer />
    </div>
  );
}
