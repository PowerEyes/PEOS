import { NextResponse } from "next/server";
import { getOrgId, serviceDb } from "@/lib/tenant";
import { rateLimited, tooMany } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPES = new Set(["Spectacle Frame", "Sunglasses", "Contact Lens Pack", "Accessory", "Other"]);
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const fail = (error: string, status = 400) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

function text(fd: FormData, key: string, max: number): string {
  const raw = fd.get(key);
  return typeof raw === "string" ? raw.trim().slice(0, max) : "";
}

/**
 * Anonymous repair intake. The browser never chooses an organisation or writes
 * directly: everything is resolved and written server-side with the service
 * role, because an anonymous visitor has no Supabase session / RLS identity.
 */
export async function POST(req: Request) {
  try {
    if (await rateLimited(req, "public_repair", 6, 3600)) return tooMany();

    const fd = await req.formData();

    // Honeypot: real users never fill this hidden field. Respond like a success
    // so bots get nothing useful, but write nothing.
    if (text(fd, "company", 100)) {
      return NextResponse.json(
        { code: "REP-0000", id: "00000000-0000-0000-0000-000000000000" },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const fullName = text(fd, "full_name", 100);
    let phone = text(fd, "phone", 20).replace(/\D/g, "");
    // Collapse common Indian prefixes so "+91 98765 43210" finds the same
    // customer as "9876543210" instead of creating a duplicate record.
    if (/^0091\d{10}$/.test(phone)) phone = phone.slice(4);
    else if (/^91\d{10}$/.test(phone)) phone = phone.slice(2);
    const email = text(fd, "email", 200).toLowerCase();
    const problem = text(fd, "problem", 2000);
    const itemType = text(fd, "item_type", 40);
    const branchId = text(fd, "branch_id", 60);
    const dueDate = text(fd, "due_date", 10);
    const consent = fd.get("consent") === "1";

    // ── Server-side validation (never trust the client) ────────────────────────
    if (fullName.length < 2) return fail("Please enter your name.");
    if (!/^\d{10,15}$/.test(phone)) return fail("Please enter a valid phone number (10–15 digits).");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Please enter a valid email address.");
    if (problem.length < 3) return fail("Please describe the problem you're facing.");
    if (!TYPES.has(itemType)) return fail("Please choose a valid item type.");

    const photos = fd.getAll("photo_0").concat(fd.getAll("photo_1"), fd.getAll("photo_2"))
      .filter((x): x is File => typeof x !== "string" && x instanceof File && x.size > 0);
    if (photos.length > MAX_PHOTOS) return fail("You can attach up to 3 photos.");
    for (const p of photos) {
      if (!p.type.startsWith("image/")) return fail("Only image files can be attached.");
      if (p.size > MAX_PHOTO_BYTES) return fail("Each photo must be under 5 MB.");
    }
    if (photos.length === 0 && !consent) return fail("Please attach a photo or tick the consent box.");

    let due_date: string | null = null;
    if (dueDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || Number.isNaN(Date.parse(dueDate))) {
        return fail("Please choose a valid due date.");
      }
      due_date = dueDate;
    }

    const orgId = await getOrgId();
    const sb = serviceDb();

    // Branch must belong to this tenant and be accepting drop-offs.
    const { data: branch, error: branchErr } = await sb.from("branches")
      .select("id, name").eq("id", branchId).eq("org_id", orgId).eq("is_active", true).maybeSingle();
    if (branchErr || !branch) return fail("That branch isn't available. Please choose another one.");

    // Find-or-create the customer by phone within this tenant. Guests get a
    // normal customer row (no auth_user_id) so staff see the ticket in the ERP.
    // Also match the +91-prefixed form already stored for older customers.
    const phoneVariants = phone.length === 10 ? [phone, `91${phone}`] : [phone];
    const { data: matches } = await sb.from("customers")
      .select("id").eq("org_id", orgId).in("phone", phoneVariants).limit(1);
    let customerId = matches?.[0]?.id as string | undefined;

    if (!customerId) {
      const { data: created, error: createErr } = await sb.from("customers").insert({
        org_id: orgId,
        branch_id: branchId,
        full_name: fullName,
        phone,
        email,
        status: "active",
        notes: "Created from public repair registration",
      }).select("id").single();
      if (createErr || !created) return fail("Could not create your customer record. Please try again.", 500);
      customerId = created.id;
    }

    // Upload photos into the same private bucket shape the portal uses.
    const paths: string[] = [];
    for (const file of photos) {
      const path = `${orgId}/${customerId}/${crypto.randomUUID()}.jpg`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { error: upErr } = await sb.storage.from("repair-images")
        .upload(path, bytes, { contentType: file.type || "image/jpeg", upsert: false });
      if (upErr) return fail("One of your photos could not be uploaded. Please try again.", 500);
      paths.push(path);
    }

    // Same repairs table, same trigger-assigned REP-… code as the portal form.
    const { data: repair, error: repairErr } = await sb.from("repairs").insert({
      org_id: orgId,
      branch_id: branchId,
      customer_id: customerId,
      item_type: itemType,
      item_brand: text(fd, "item_brand", 80) || null,
      item_model: text(fd, "item_model", 80) || null,
      item_color: text(fd, "item_color", 60) || null,
      frame_no: text(fd, "frame_no", 80) || null,
      problem,
      due_date,
      images: paths,
      photo_consent: paths.length === 0,
      photo_consent_at: paths.length === 0 ? new Date().toISOString() : null,
      status: "pending",
      paid: false,
    }).select("id, code").single();

    if (repairErr || !repair) return fail("Could not save your repair. Please try again.", 500);

    return NextResponse.json(
      { code: repair.code, id: repair.id, branch: branch.name },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e: any) {
    console.error("[public/repair]", e?.message ?? e);
    return fail("Something went wrong. Please try again.", 500);
  }
}
