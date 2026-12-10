import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authToken, isAuthEnabled, isPasswordValid } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const s = await getSettings().catch(() => null);
  const dbPw = s?.adminPassword;
  if (!isAuthEnabled(dbPw)) return NextResponse.json({ ok: true });

  // The last X-Forwarded-For entry is the one Nginx appended (the real client IP); the first
  // is whatever the client sent and would let anyone mint a fresh rate-limit bucket per try.
  const ip =
    (req.headers.get("x-forwarded-for") ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .pop() || "local";
  const limit = rateLimit(`login:${ip}`, 20, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many attempts. Try again in ${limit.retryAfter}s.` }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  const candidate = typeof body.password === "string" ? body.password : "";
  if (!isPasswordValid(candidate, dbPw)) {
    return NextResponse.json({ error: "Incorrect password" }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  const forwardedProto = req.headers.get("x-forwarded-proto");
  const isHttps = forwardedProto === "https" || req.nextUrl.protocol === "https:";
  res.cookies.set(AUTH_COOKIE, await authToken(dbPw, s?.webhookSecret), {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
