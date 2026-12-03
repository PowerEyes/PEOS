import { supabaseServer } from "@/lib/supabase/server";
import { LedgerView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const { data } = await supabaseServer().from("stock_movements").select("id, branch_id, delta, reason, note, reverses_id, created_at, products(model, sku), branches(name)").order("id", { ascending: false }).limit(150);
  return <LedgerView rows={(data ?? []) as any[]} />;
}
