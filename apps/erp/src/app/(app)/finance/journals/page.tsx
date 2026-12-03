import { supabaseServer } from "@/lib/supabase/server";
import { JournalsView } from "./view";
export const dynamic = "force-dynamic";

export default async function JournalsPage() {
  const sb = supabaseServer();
  const [{ data: accounts }, { data: journals }, { data: lines }, { data: periods }] = await Promise.all([
    sb.from("gl_accounts").select("id, code, name, type").eq("active", true).order("code"),
    sb.from("gl_journals").select("id, journal_no, journal_date, reference, memo, reverses_id").order("journal_no", { ascending: false }).limit(50),
    sb.from("gl_journal_lines").select("journal_id, account_id, debit, credit").limit(500),
    sb.from("accounting_periods").select("id, period_start, period_end, status").order("period_start", { ascending: false }).limit(12),
  ]);
  return <JournalsView accounts={accounts ?? []} journals={journals ?? []} lines={lines ?? []} periods={periods ?? []} />;
}
