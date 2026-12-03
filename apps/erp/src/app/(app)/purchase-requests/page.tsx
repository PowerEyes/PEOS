import { supabaseServer } from "@/lib/supabase/server";
import { RequestsView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const [{ data: branches }, { data: rows }, { data: { user } }] = await Promise.all([
    sb.from("branches").select("id, name").order("name"),
    sb.from("purchase_requests").select("*").order("created_at", { ascending: false }).limit(100),
    sb.auth.getUser(),
  ]);
  return <RequestsView userId={user?.id ?? ""} branches={branches ?? []} rows={(rows ?? []) as any[]} />;
}
