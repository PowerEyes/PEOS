import { redirect } from "next/navigation";
import { getSiteSession } from "@/lib/auth";
import SecurityClient from "./security-client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Security settings" };

export default async function SecurityPage() {
  const session = await getSiteSession();
  if (!session) redirect("/auth/login?next=/account/security");
  return <SecurityClient email={session.user.email} />;
}
