import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, isDashboardSession } from "@/lib/auth";
import { tick } from "@/lib/scheduler";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * Runs any due scheduled jobs (check-ins, reminders, daily summary). The built-in scheduler
 * already does this every minute; this endpoint lets an external cron do it too (idempotent).
 */
async function handle(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret) {
    const provided =
      req.nextUrl.searchParams.get("secret") || req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
    if (provided !== secret) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  } else {
    // Without a cron secret the endpoint must not be triggerable from the open internet.
    const s = await getSettings();
    const authed = await isDashboardSession(req.cookies.get(AUTH_COOKIE)?.value, s.adminPassword, s.webhookSecret);
    if (!authed) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const ran = await tick();
    return NextResponse.json({ ok: true, ran });
  } catch (err) {
    console.error("[chitti] cron tick failed:", err);
    return NextResponse.json({ ok: false, error: "Tick failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
