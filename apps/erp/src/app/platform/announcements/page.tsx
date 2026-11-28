import { supabaseServer } from "@/lib/supabase/server";
import { requirePlatform } from "@/lib/platform-guard";
import { AnnouncementPanel } from "../support/announcement-panel";

export const dynamic = "force-dynamic";

export default async function AnnouncementsPage() {
  await requirePlatform();
  const sb = supabaseServer();
  const { data: announcements } = await sb.from("announcements").select("*").order("published_at", { ascending: false });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Announcement Management</h1>
      {/* The publish form writes to announcements through the gated server
          action; the list below it is the same table, never a dead button. */}
      <AnnouncementPanel announcements={announcements ?? []} />
    </div>
  );
}
