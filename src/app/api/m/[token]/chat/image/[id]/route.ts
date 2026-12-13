import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { chatMessages } from "@/db/schema";
import { isInlineChatFile, readChatFile } from "@/lib/chat";
import { findPortalMember } from "@/lib/portal";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string; id: string }> };

/**
 * The file attached to a message, for a teammate's portal (the token is the credential).
 * Same rule as the dashboard: media plays inline, anything unexpected downloads as itself.
 */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const { token, id: idParam } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "This link is not active any more." }, { status: 404 });
  await ensureDb();
  const id = Number(idParam);
  const [row] = await db
    .select({ imagePath: chatMessages.imagePath, fileName: chatMessages.fileName, fileMime: chatMessages.fileMime })
    .from(chatMessages)
    .where(eq(chatMessages.id, id))
    .limit(1);
  if (!row?.imagePath) return NextResponse.json({ error: "No file on that message." }, { status: 404 });
  const file = await readChatFile(row.imagePath, row.fileMime);
  if (!file) return NextResponse.json({ error: "File not found." }, { status: 404 });
  const inline = isInlineChatFile(file.mime);
  const name = row.fileName || "attachment";
  const ascii = name.replace(/[^ -~]/g, "_").replace(/["\\]/g, "_");
  return new NextResponse(new Uint8Array(file.data), {
    headers: {
      "Content-Type": inline ? file.mime : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=31536000, immutable",
      "Content-Length": String(file.data.length),
    },
  });
}
