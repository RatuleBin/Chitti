import { NextResponse, type NextRequest } from "next/server";
import { ensureDb } from "@/db";
import { AUTH_COOKIE, isDashboardSession } from "@/lib/auth";
import { ingestPastedEmailText } from "@/lib/gmail";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  await ensureDb();
  const secret = process.env.WEBHOOK_SECRET?.trim();
  const provided = req.nextUrl.searchParams.get("secret") || req.headers.get("x-webhook-secret") || "";
  if (secret) {
    if (provided !== secret) return NextResponse.json({ error: "Unauthorized webhook" }, { status: 401 });
  } else {
    // No shared secret configured: only the signed-in dashboard may post here, so the
    // endpoint can never be used anonymously to write rows into the workspace.
    const s = await getSettings();
    const authed = await isDashboardSession(req.cookies.get(AUTH_COOKIE)?.value, s.adminPassword, s.webhookSecret);
    if (!authed) return NextResponse.json({ error: "Unauthorized webhook" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const subject = typeof body.subject === "string" ? body.subject : "";
  const from = typeof body.from === "string" ? body.from : "";
  const text = typeof body.text === "string" ? body.text : typeof body.body === "string" ? body.body : "";

  // The labels alone are not content: an empty POST used to slip through and create a
  // junk "Vendor From:" product. Require something a human actually wrote.
  const bodyText = text.trim();
  if (!bodyText && !subject.trim() && !from.trim()) {
    return NextResponse.json({ error: "Empty email payload" }, { status: 400 });
  }
  if (bodyText.length < 10) {
    return NextResponse.json({ error: "That email has no readable content." }, { status: 400 });
  }

  const combined = [`Subject: ${subject}`, `From: ${from}`, bodyText].filter(Boolean).join("\n");

  const { added } = await ingestPastedEmailText(combined);
  return NextResponse.json({ ok: true, addedCount: added.length, products: added });
}
