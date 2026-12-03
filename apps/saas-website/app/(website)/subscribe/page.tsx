import { redirect } from "next/navigation";
import { getSiteSession } from "@/lib/auth";
import { anonDb } from "@/lib/db";
import SubscribeForm from "./subscribe-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Choose a plan" };

export default async function SubscribePage({
  searchParams,
}: {
  searchParams?: { change?: string | string[] };
}) {
  const session = await getSiteSession();
  if (!session) redirect("/auth/login?next=/subscribe");

  const { data } = await anonDb().rpc("public_plans");
  const plans = (data ?? []) as any[];
  const change = searchParams?.change;
  const changeMode = (Array.isArray(change) ? change[0] : change) === "1";

  return <SubscribeForm plans={plans} changeMode={changeMode} />;
}
