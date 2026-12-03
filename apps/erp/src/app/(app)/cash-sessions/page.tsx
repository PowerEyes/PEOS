import { supabaseServer } from "@/lib/supabase/server";
import { SessionsView } from "./view";

export const dynamic = "force-dynamic";

export default async function CashSessionsPage() {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const [{ data: branches }, { data: sessions }] = await Promise.all([
    sb.from("branches").select("id, name").order("name"),
    sb.from("cash_sessions").select("id, branch_id, cashier_id, opened_at, closed_at, opening_float, expected_cash, counted_cash, variance, variance_reason, status").order("opened_at", { ascending: false }).limit(50),
  ]);
  return <SessionsView userId={user?.id ?? ""} branches={branches ?? []} sessions={(sessions ?? []) as any[]} />;
}
