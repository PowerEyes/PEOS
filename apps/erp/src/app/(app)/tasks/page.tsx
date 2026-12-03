import { supabaseServer } from "@/lib/supabase/server";
import { TasksView } from "./view";
export const dynamic = "force-dynamic";
export default async function Page() {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const [{ data: tasks }, { data: people }] = await Promise.all([
    sb.from("tasks").select("*").order("status").order("due_date", { ascending: true, nullsFirst: false }).limit(200),
    sb.from("profiles").select("id, full_name").order("full_name"),
  ]);
  return <TasksView userId={user?.id ?? ""} tasks={(tasks ?? []) as any[]} people={(people ?? []) as any[]} />;
}
