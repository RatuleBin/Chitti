import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { chatMessages } from "@/db/schema";
import { eq } from "drizzle-orm";
import { readChatImage } from "@/lib/chat";

export const dynamic = "force-dynamic";

/** The photo attached to a message; the dashboard cookie is the credential. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  await ensureDb();
  const id = Number((await ctx.params).id);
  const [row] = await db.select({ imagePath: chatMessages.imagePath }).from(chatMessages).where(eq(chatMessages.id, id)).limit(1);
  if (!row?.imagePath) return NextResponse.json({ error: "No photo on that message." }, { status: 404 });
  const file = await readChatImage(row.imagePath);
  if (!file) return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  return new NextResponse(new Uint8Array(file.data), {
    headers: { "Content-Type": file.mime, "Cache-Control": "private, max-age=31536000, immutable", "Content-Length": String(file.data.length) },
  });
}
