import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authToken, getActiveAdminPassword } from "@/lib/auth";
import { getSettings } from "@/lib/settings";

const PUBLIC_PATHS = ["/login", "/api/webhooks", "/api/health", "/api/auth", "/api/cron"];

/** Dashboard authentication guard — active whenever ADMIN_PASSWORD or settings.adminPassword is set. */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }

  let dbPw: string | undefined;
  if (process.env.ADMIN_PASSWORD === undefined) {
    const s = await getSettings().catch(() => null);
    dbPw = s?.adminPassword;
  }
  const activePassword = getActiveAdminPassword(dbPw);
  if (!activePassword) return NextResponse.next();

  const cookie = request.cookies.get(AUTH_COOKIE)?.value;
  if (cookie && cookie === (await authToken(activePassword))) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp)$).*)"],
};
