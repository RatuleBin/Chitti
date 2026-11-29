import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authToken, getActiveAdminPassword } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const s = await getSettings().catch(() => null);
  const activePassword = getActiveAdminPassword(s?.adminPassword);
  if (!activePassword) return NextResponse.json({ ok: true });

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  const limit = rateLimit(`login:${ip}`, 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many attempts. Try again in ${limit.retryAfter}s.` }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  const candidate = typeof body.password === "string" ? body.password.trim() : "";
  if (!candidate || candidate !== activePassword) {
    return NextResponse.json({ error: "Incorrect password" }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  const forwardedProto = req.headers.get("x-forwarded-proto");
  const isHttps = forwardedProto === "https" || req.nextUrl.protocol === "https:";
  res.cookies.set(AUTH_COOKIE, await authToken(activePassword), {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
