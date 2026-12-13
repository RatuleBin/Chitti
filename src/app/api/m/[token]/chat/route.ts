import { NextResponse, type NextRequest } from "next/server";
import { chatRoster, chatViews, listChat, memberActor, postChatMessage, saveChatFile, saveChatImage, validChatText } from "@/lib/chat";
import { MAX_CHAT_FILE_BYTES } from "@/lib/chat-limits";
import { findPortalMember } from "@/lib/portal";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

/** Anything bigger than the file limit never gets parsed — refused straight from the header. */
const MAX_UPLOAD_BYTES = MAX_CHAT_FILE_BYTES + 8 * 1024 * 1024;

/** A teammate's view of the team chat, through their portal link (the token is the credential). */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { token } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "This link is not active any more." }, { status: 404 });
  const since = Number(req.nextUrl.searchParams.get("since")) || 0;
  const s = await getSettings();
  const [messages, roster] = await Promise.all([listChat(since), since > 0 ? Promise.resolve(null) : chatRoster(s)]);
  return NextResponse.json({
    messages: await chatViews(messages, memberActor(member)),
    roster,
    viewer: { kind: "member" as const, name: member.name, role: memberActor(member).role },
  });
}

/**
 * A teammate's line in the chat: text, a file, or both. Files arrive as multipart (any type
 * up to the limit); the old photo-as-data-URL body still works.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { token } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "This link is not active any more." }, { status: 404 });
  if (!rateLimit(`portal-chat:${member.id}`, 30, 60_000).ok) {
    return NextResponse.json({ error: "Too many messages, wait a minute and try again." }, { status: 429 });
  }

  const contentType = req.headers.get("content-type") ?? "";
  let text = "";
  let replyToId: number | null = null;
  let saved: { stored: string; fileName: string; mime: string } | null = null;
  let legacyImage: string | null = null;

  if (contentType.includes("multipart/form-data")) {
    const length = Number(req.headers.get("content-length") ?? 0);
    if (length > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: `That file is too large — the limit is ${Math.round(MAX_CHAT_FILE_BYTES / 1024 / 1024)} MB.` }, { status: 413 });
    }
    const form = await req.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "That upload could not be read." }, { status: 400 });
    text = validChatText(typeof form.get("text") === "string" ? form.get("text") : "") ?? "";
    const rt = Number(form.get("replyToId"));
    replyToId = Number.isInteger(rt) && rt > 0 ? rt : null;
    const picked = form.get("file");
    if (picked instanceof File && picked.size > 0) {
      saved = await saveChatFile(picked);
      if (!saved) {
        return NextResponse.json({ error: `That file could not be saved — files up to ${Math.round(MAX_CHAT_FILE_BYTES / 1024 / 1024)} MB are allowed.` }, { status: 400 });
      }
    }
  } else {
    const body = ((await req.json().catch(() => ({}))) as Record<string, unknown>) ?? {};
    text = validChatText(body.text) ?? "";
    replyToId = typeof body.replyToId === "number" ? body.replyToId : null;
    const wantsImage = typeof body.image === "string" && body.image.length > 0;
    if (wantsImage) {
      legacyImage = await saveChatImage(body.image);
      if (!legacyImage) return NextResponse.json({ error: "That photo could not be saved. Try a smaller one." }, { status: 400 });
    }
  }

  const image = saved?.stored ?? legacyImage;
  if (!text && !image) return NextResponse.json({ error: "Type a message first (under 2000 characters)." }, { status: 400 });

  const actor = memberActor(member);
  const row = await postChatMessage({
    actor,
    text,
    replyToId,
    image,
    fileName: saved?.fileName ?? null,
    fileMime: saved?.mime ?? null,
  });
  return NextResponse.json({ message: (await chatViews([row], actor))[0] });
}
