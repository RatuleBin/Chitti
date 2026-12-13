import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { chatMessages } from "@/db/schema";
import { eq } from "drizzle-orm";
import { isInlineChatFile, readChatFile } from "@/lib/chat";

export const dynamic = "force-dynamic";

/**
 * The file attached to a message: photos, video and audio play inline in the page, PDFs open
 * in the browser's viewer, and everything else (an HTML page, a spreadsheet, a zip) is served
 * as a plain download so nothing hostile ever runs on this origin. The cookie is the credential.
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  await ensureDb();
  const id = Number((await ctx.params).id);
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
