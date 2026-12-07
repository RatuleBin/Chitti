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
  // A video-call invitation a teammate opens from WhatsApp: the token is the credential.
  "/j",
  // Remote-support link a teammate opens from WhatsApp: the token is the credential.
  "/s",
  "/api/support/session",
  // Fallback screen frames from the teammate's browser during a support session.
  "/api/live/push",
  // ICE servers (STUN, plus the owner's TURN relay when configured). The public join pages need
  // these before anyone has logged in, and they are handed to the browser anyway.
  "/api/rtc",
  // The Chitti agent has no cookie: it pairs with a six-digit code and then presents its own key,
  // which is checked per request inside the routes.
  "/api/remote/pair",
  "/api/remote/frame",
  // The agent also has to be able to say why it is stuck, and to hang up when its window closes.
  // Both are keyed by the agent key it was given, so knowing a path is not enough to use it.
  "/api/remote/notice",
  "/api/remote/end",
  // Where the teammate downloads the agent: a redirect, plus the plain-language page around it.
  "/api/agent",
  "/agent",
];

/**
 * Public only at the exact path. The WebRTC handshake lives here (the room name is derived from a
 * token), but `/api/call/invite` is an owner action and must stay behind the login.
 */
const PUBLIC_EXACT = new Set(["/api/call"]);

/** Dashboard authentication guard — active whenever ADMIN_PASSWORD or settings.adminPassword is set. */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (
    PUBLIC_EXACT.has(pathname) ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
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
