import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authToken, isAuthEnabled } from "@/lib/auth";
import { getSettings } from "@/lib/settings";

const PUBLIC_PATHS = [
  "/login",
  "/api/webhooks",
  "/api/health",
  "/api/auth",
  "/api/cron",
  // Shared recording links: the unguessable token is the credential, so anyone
  // with the link can watch without an account.
  "/r",
  "/api/share",
  // A teammate's own portal: the long random token in the URL is the credential.
  "/m",
  "/api/m",
  // Remote-support link a teammate opens from WhatsApp: the token is the credential.
  "/s",
  "/api/support/session",
  // The helper on the teammate's PC identifies itself with that same session token.
  "/api/remote/agent",
  // WebRTC handshake for the video rooms; the room name is derived from that same token.
  "/api/call",
];

/** Dashboard authentication guard — active whenever ADMIN_PASSWORD or settings.adminPassword is set. */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }

  const s = await getSettings().catch(() => null);
  const dbPw = s?.adminPassword;
  if (!isAuthEnabled(dbPw)) return NextResponse.next();

  const cookie = request.cookies.get(AUTH_COOKIE)?.value;
  if (cookie && cookie === (await authToken(dbPw))) return NextResponse.next();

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
