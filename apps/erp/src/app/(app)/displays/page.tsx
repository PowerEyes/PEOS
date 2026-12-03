import { getScopeCtx } from "@/lib/branch-scope";
import { supabaseServer } from "@/lib/supabase/server";
import { DisplaysView } from "./view";

export const dynamic = "force-dynamic";

export default async function Page() {
  const sb = supabaseServer(), { scope, only } = await getScopeCtx();
  const [branches, nodes, variants, balances, locations, layouts, placements, audits, currentUser] = await Promise.all([
    sb.from("branches").select("id,name,code").eq("is_active", true).order("name"),
    only(sb.from("display_hierarchy").select("id,org_id,branch_id,level,parent_id,code,label,display_type,capacity,width_mm,height_mm,depth_mm,qr_token,position,is_active").order("level").order("code")),
    sb.from("product_variants").select("id,product_id,brand,model,color,color_code,size,eye,bridge,temple,sku,barcode,gtin,image,status,products(id,model,sku,brands(name))").order("model").limit(3000),
    only(sb.from("stock_balances_variant").select("id,branch_id,location_id,variant_id,on_hand,reserved,available,stock_locations(code,kind)")).limit(10000),
    sb.from("stock_locations").select("id,branch_id,code,kind,label").order("code"),
    sb.from("display_layout_settings").select("branch_id,layout,updated_at"),
    sb.from("display_placements").select("id,org_id,branch_id,slot_id,variant_id,physical_unit_ref,placed_by,placed_at,source_movement_id").is("removed_at", null).order("placed_at", { ascending: false }).limit(3000),
    only(sb.from("display_audits").select("id,branch_id,placement_id,variant_id,from_slot_id,to_slot_id,action,actor,at,details").order("at", { ascending: false }).limit(200)),
    sb.auth.getUser(),
  ]);

  // Slots and placements are filtered by the branch nodes the user can see.
  const visibleNodes = (nodes.data ?? []) as any[];
  const nodeIds = new Set(visibleNodes.map((n) => n.id));
  const { data: allSlots } = await sb.from("display_slots")
    .select("id,org_id,branch_id,node_id,code,capacity,width_mm,height_mm,depth_mm,qr_token,is_active,display_hierarchy(id,label,level,parent_id,branch_id)")
    .order("code").limit(5000);
  const slots = (allSlots ?? []).filter((s: any) => nodeIds.has(s.node_id));
  const slotIds = new Set(slots.map((s: any) => s.id));
  const visiblePlacements = ((placements.data ?? []) as any[]).filter((p) => slotIds.has(p.slot_id));

  return <DisplaysView
    scope={scope}
    currentUser={currentUser.data.user?.id ?? ""}
    branches={(branches.data ?? []) as any[]}
    nodes={visibleNodes}
    slots={slots as any[]}
    placements={visiblePlacements}
    variants={(variants.data ?? []) as any[]}
    balances={(balances.data ?? []) as any[]}
    locations={(locations.data ?? []) as any[]}
    layouts={(layouts.data ?? []) as any[]}
    audits={(audits.data ?? []) as any[]}
  />;
}
