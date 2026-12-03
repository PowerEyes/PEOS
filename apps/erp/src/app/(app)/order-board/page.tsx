import { supabaseServer } from "@/lib/supabase/server";
import { BoardView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const { data: states } = await sb.from("sale_order_states").select("*").not("legacy_status", "in", "(draft,sent,converted,rejected,delivered,cancelled)").order("code", { ascending: false }).limit(100);
  const ids = (states ?? []).map((s: any) => s.sale_id);
  const { data: lines } = ids.length ? await sb.from("sale_lines").select("id, sale_id, description, qty, fulfilled_qty, line_type").in("sale_id", ids).neq("line_type", "service") : { data: [] as any[] };
  return <BoardView states={(states ?? []) as any[]} lines={(lines ?? []) as any[]} />;
}
