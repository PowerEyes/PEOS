import { supabaseAdmin } from "@/lib/supabase/admin";
import { requirePlatform } from "@/lib/platform-guard";
import { CouponsPanel } from "./panel";
export const dynamic = "force-dynamic";
export default async function PlatformCoupons() {
  const pu = await requirePlatform();
  const admin = supabaseAdmin();
  const [{ data: coupons }, { data: reds }, { data: plans }] = await Promise.all([
    admin.from("billing_coupons").select("*").order("created_at", { ascending: false }).limit(200),
    admin.from("billing_coupon_redemptions").select("coupon_id, subscription_invoices(status)").limit(5000),
    admin.from("billing_plans").select("code, name").order("name"),
  ]);
  const used = new Map<string, number>();
  for (const r of (reds ?? []) as any[]) if (r.subscription_invoices?.status !== "void") used.set(r.coupon_id, (used.get(r.coupon_id) ?? 0) + 1);
  return <CouponsPanel coupons={(coupons ?? []) as any[]} used={Object.fromEntries(used)} plans={(plans ?? []) as any[]} canManage={["super_admin", "billing"].includes(pu.platform_role)} />;
}
