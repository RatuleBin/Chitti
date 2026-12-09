import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { chatMessages } from "@/db/schema";
import { readChatImage } from "@/lib/chat";
import { findPortalMember } from "@/lib/portal";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string; id: string }> };

/** The photo attached to a message, for a teammate's portal (the token is the credential). */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const { token, id: idParam } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "This link is not active any more." }, { status: 404 });
  await ensureDb();
  const id = Number(idParam);
  const [row] = await db.select({ imagePath: chatMessages.imagePath }).from(chatMessages).where(eq(chatMessages.id, id)).limit(1);
  if (!row?.imagePath) return NextResponse.json({ error: "No photo on that message." }, { status: 404 });
  const file = await readChatImage(row.imagePath);
  if (!file) return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  return new NextResponse(new Uint8Array(file.data), {
    headers: { "Content-Type": file.mime, "Cache-Control": "private, max-age=31536000, immutable", "Content-Length": String(file.data.length) },
  });
}
