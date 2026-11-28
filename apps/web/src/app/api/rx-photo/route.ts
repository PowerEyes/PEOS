import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { dbError } from "@poweros/business-rules";
import { rateLimited, tooMany } from "@/lib/ratelimit";
import { getOrgId, serviceDb } from "@/lib/tenant";

export const runtime = "nodejs";

/** Store the already-compressed hard-copy JPEG in the private bucket.
 *
 * The browser does the format detection + canvas compression (no server-side
 * image runtime), so this endpoint only accepts a real JPEG, pins the object to
 * the current store tenant, and gives it an unguessable name. The returned path
 * travels through the cart → quote → sales.rx_snapshot and is what turns into a
 * short-lived signed URL on both the ERP and customer order detail screens.
 */
export async function POST(req: Request) {
  if (await rateLimited(req, "rx-photo", 12, 600)) return tooMany();
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "Photo storage is not configured." }, { status: 503 });
  }

  const form = await req.formData().catch(() => null);
  const file: any = form?.get("file");
  if (!file || typeof file.arrayBuffer !== "function" || typeof file.size !== "number") {
    return NextResponse.json({ error: "Choose a prescription photo first." }, { status: 400 });
  }
  if (file.size > 8_000_000) {
    return NextResponse.json({ error: "That photo is over 8 MB. Take a smaller picture and try again." }, { status: 400 });
  }

  // Verify the JPEG signature too — a renamed PDF must never reach the bucket.
  const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
  if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) {
    return NextResponse.json({ error: "Only a compressed JPEG prescription photo can be stored." }, { status: 400 });
  }

  const orgId = await getOrgId();
  const path = `${orgId}/${randomUUID()}.jpg`;
  const blob = new Blob([await file.arrayBuffer()], { type: "image/jpeg" });
  const { error } = await serviceDb().storage
    .from("prescriptions")
    .upload(path, blob, {
      contentType: "image/jpeg",
      cacheControl: "3600",
      upsert: false,
    });
  if (error) {
    console.error("Rx photo upload failed:", error.message);
    return NextResponse.json({ error: dbError(error.message) }, { status: 500 });
  }
  return NextResponse.json({ path });
}
