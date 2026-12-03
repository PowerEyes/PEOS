import { NextResponse, type NextRequest } from "next/server";

/**
 * RETIRED. The platform console now lives in the ERP at /platform, which enforces platform roles,
 * mandatory two-step verification and the IP allowlist. This app only forwards visitors there and
 * refuses every API call, so no platform operation can bypass those controls.
 */
const MAP: [RegExp, string][] = [
  [/^\/organisations(\/.*)?$/, "/platform/companies$1"],
  [/^\/billing/, "/platform/billing"],
  [/^\/support/, "/platform/support"],
  [/^\/admin/, "/platform/admin"],
];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "This console has moved to the ERP /platform area." }, { status: 410 });
  const erp = (process.env.NEXT_PUBLIC_ERP_URL || "").replace(/\/$/, "");
  if (!erp) return new NextResponse("The platform console has moved to the ERP at /platform. Set NEXT_PUBLIC_ERP_URL to forward automatically.", { status: 410 });
  for (const [re, to] of MAP) if (re.test(pathname)) return NextResponse.redirect(erp + pathname.replace(re, to).replace(/\/$/, ""), 308);
  return NextResponse.redirect(`${erp}/platform`, 308);
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
