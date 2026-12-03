import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const password = typeof b?.password === "string" ? b.password : "";
  if (password.length < 8 || password.length > 128) return NextResponse.json({ error: "Use a password of 8 to 128 characters." }, { status: 400 });
  const anon = createClient();
  let userId: string | null = null;
  if (typeof b?.token_hash === "string" && b.token_hash) {
    const { data, error } = await anon.auth.verifyOtp({ type: "recovery", token_hash: b.token_hash });
    if (!error) userId = data.user?.id ?? null;
  } else if (typeof b?.access_token === "string" && b.access_token) {
    const { data, error } = await anon.auth.getUser(b.access_token);
    if (!error) userId = data.user?.id ?? null;
  }
  if (!userId) return NextResponse.json({ error: "This reset link is invalid or has expired. Request a new one." }, { status: 400 });
  const { error } = await createAdminClient().auth.admin.updateUserById(userId, { password });
  if (error) return NextResponse.json({ error: "Could not update the password. Please try again." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
