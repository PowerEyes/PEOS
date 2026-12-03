import Link from "next/link";
import { redirect } from "next/navigation";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTickets } from "@/lib/support";
import { SupportPanel } from "./support-panel";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Support",
  description: "Create and track support requests from your PowerOS customer portal.",
  alternates: { canonical: "/support" },
  robots: { index: false, follow: false },
};

export default async function SupportPage() {
  const session = await getSiteSession();
  if (!session) redirect("/auth/login?next=/support");
  if (!session.primaryOrganisationId) redirect("/onboarding");

  const tickets = await getTickets(createAdminClient(), session.primaryOrganisationId);

  return (
    <div className="min-h-screen bg-navy-50 px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <Link href="/dashboard" className="text-sm text-slate-600 hover:text-navy-900 hover:underline">
          ← Back to dashboard
        </Link>
        <SupportPanel initialTickets={tickets} />
        <p className="text-xs text-slate-500">
          For urgent account or billing issues, also see the {" "}
          <Link href="/help" className="underline">help centre</Link> and {" "}
          <Link href="/status" className="underline">system status</Link>.
        </p>
      </div>
    </div>
  );
}
