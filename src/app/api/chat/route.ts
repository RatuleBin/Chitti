import { NextResponse, type NextRequest } from "next/server";
import { chatRoster, chatViews, listChat, ownerActor, openNotices, postChatMessage, saveChatFile, saveChatImage, validChatText } from "@/lib/chat";
import { MAX_CHAT_FILE_BYTES } from "@/lib/chat-limits";
import { notifyTeamOfChatPost } from "@/lib/chat-notify";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { publicBaseUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

/** The team chat for the dashboard: the latest lines, the people in them, and what Chitti noticed. */
export async function GET(req: NextRequest) {
  const s = await getSettings();
  const actor = ownerActor(s);
  const since = Number(req.nextUrl.searchParams.get("since")) || 0;
  // The people in the room come with the first load only; a poll just brings the new lines.
  const [messages, roster, notes] = await Promise.all([listChat(since), since > 0 ? Promise.resolve(null) : chatRoster(s), openNotices()]);
  return NextResponse.json({
    messages: await chatViews(messages, actor),
    roster,
    notes,
    viewer: { kind: actor.kind, name: actor.name, role: "Owner" },
  });
}

/** Anything bigger than the file limit never gets parsed — refused straight from the header. */
const MAX_UPLOAD_BYTES = MAX_CHAT_FILE_BYTES + 8 * 1024 * 1024;

/**
 * A line from the owner: text, a file, or both, optionally answering another message. Files
 * arrive as multipart (any type up to the limit); the old photo-as-data-URL body still works.
 * Unless switched off (per message, or in Settings), every teammate also receives it on
 * WhatsApp with a link that opens their portal on the chat tab.
 */
export async function POST(req: NextRequest) {
  const s = await getSettings();
  if (!rateLimit("chat:owner", 30, 60_000).ok) return NextResponse.json({ error: "Too many messages, wait a minute and try again." }, { status: 429 });

  const contentType = req.headers.get("content-type") ?? "";
  let text = "";
  let replyToId: number | null = null;
  let notify = s.chatNotifyTeam;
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
    notify = form.get("notify") === "true";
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
    notify = typeof body.notify === "boolean" ? body.notify : s.chatNotifyTeam;
    const wantsImage = typeof body.image === "string" && body.image.length > 0;
    if (wantsImage) {
      legacyImage = await saveChatImage(body.image);
      if (!legacyImage) return NextResponse.json({ error: "That photo could not be saved. Try a smaller one." }, { status: 400 });
    }
  }

  const image = saved?.stored ?? legacyImage;
  if (!text && !image) return NextResponse.json({ error: "Type a message first (under 2000 characters)." }, { status: 400 });

  const row = await postChatMessage({
    actor: ownerActor(s),
    text,
    replyToId,
    image,
    fileName: saved?.fileName ?? null,
    fileMime: saved?.mime ?? null,
  });

  const hasImage = saved ? saved.mime.startsWith("image/") : Boolean(legacyImage);
  let notified: Awaited<ReturnType<typeof notifyTeamOfChatPost>> | null = null;
  if (notify) {
    try {
      notified = await notifyTeamOfChatPost(s, { text, hasImage, hasFile: Boolean(image) }, { baseUrl: publicBaseUrl(req.headers) });
    } catch (err) {
      console.error("[chitti] chat post WhatsApp relay failed:", err instanceof Error ? err.message : err);
      notified = { sent: 0, delivered: 0, reason: "WhatsApp is not connected." };
    }
  }
  return NextResponse.json({ message: (await chatViews([row], ownerActor(s)))[0], notified });
}
