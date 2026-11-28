import { NextResponse, type NextRequest } from "next/server";
import { ensureDb } from "@/db";
import { ingestPastedEmailText } from "@/lib/gmail";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  await ensureDb();
  const secret = process.env.WEBHOOK_SECRET?.trim();
  const provided = req.nextUrl.searchParams.get("secret") || req.headers.get("x-webhook-secret") || "";
  if (secret && provided !== secret) {
    return NextResponse.json({ error: "Unauthorized webhook" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const subject = typeof body.subject === "string" ? body.subject : "";
  const from = typeof body.from === "string" ? body.from : "";
  const text = typeof body.text === "string" ? body.text : typeof body.body === "string" ? body.body : "";

  const combined = [`Subject: ${subject}`, `From: ${from}`, text].filter(Boolean).join("\n");
  if (combined.trim().length < 10) {
    return NextResponse.json({ error: "Empty email payload" }, { status: 400 });
  }

  const { added } = await ingestPastedEmailText(combined);
  return NextResponse.json({ ok: true, addedCount: added.length, products: added });
}
