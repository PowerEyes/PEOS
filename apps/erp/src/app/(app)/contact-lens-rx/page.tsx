import { supabaseServer } from "@/lib/supabase/server";
import { RxView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const [{ data: branches }, { data: rows }] = await Promise.all([
    sb.from("branches").select("id, name").order("name"),
    sb.from("contact_lens_rx").select("*, customers(full_name, phone)").order("created_at", { ascending: false }).limit(50),
  ]);
  return <RxView branches={branches ?? []} rows={(rows ?? []) as any[]} />;
}
