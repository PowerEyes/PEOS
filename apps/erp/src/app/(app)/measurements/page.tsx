import { supabaseServer } from "@/lib/supabase/server";
import { MeasView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const [{ data: branches }, { data: rows }] = await Promise.all([
    sb.from("branches").select("id, name").order("name"),
    sb.from("optical_measurements").select("*, customers(full_name)").order("measured_at", { ascending: false }).limit(50),
  ]);
  return <MeasView branches={branches ?? []} rows={(rows ?? []) as any[]} />;
}
