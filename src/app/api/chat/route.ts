import { NextResponse, type NextRequest } from "next/server";
import { chatRoster, chatViews, listChat, ownerActor, openNotices, postChatMessage, saveChatImage, validChatText } from "@/lib/chat";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";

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

/** A line from the owner: text, a photo, or both, optionally answering another message. */
export async function POST(req: NextRequest) {
  const body = ((await req.json().catch(() => ({}))) as Record<string, unknown>) ?? {};
  const s = await getSettings();
  if (!rateLimit("chat:owner", 30, 60_000).ok) return NextResponse.json({ error: "Too many messages, wait a minute and try again." }, { status: 429 });
  const text = validChatText(body.text) ?? "";
  const wantsImage = typeof body.image === "string" && body.image.length > 0;
  const image = wantsImage ? await saveChatImage(body.image) : null;
  if (wantsImage && !image) return NextResponse.json({ error: "That photo could not be saved. Try a smaller one." }, { status: 400 });
  if (!text && !image) return NextResponse.json({ error: "Type a message first (under 2000 characters)." }, { status: 400 });
  const row = await postChatMessage({ actor: ownerActor(s), text, replyToId: typeof body.replyToId === "number" ? body.replyToId : null, image });
  return NextResponse.json({ message: (await chatViews([row], ownerActor(s)))[0] });
}
