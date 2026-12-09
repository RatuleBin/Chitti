import { NextResponse, type NextRequest } from "next/server";
import { chatRoster, chatViews, listChat, memberActor, postChatMessage, saveChatImage, validChatText } from "@/lib/chat";
import { findPortalMember } from "@/lib/portal";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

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

/** A teammate's line in the chat. Chitti reads it and remembers what matters; it never answers here. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { token } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "This link is not active any more." }, { status: 404 });
  if (!rateLimit(`portal-chat:${member.id}`, 30, 60_000).ok) {
    return NextResponse.json({ error: "Too many messages, wait a minute and try again." }, { status: 429 });
  }
  const body = ((await req.json().catch(() => ({}))) as Record<string, unknown>) ?? {};
  const text = validChatText(body.text) ?? "";
  const wantsImage = typeof body.image === "string" && body.image.length > 0;
  const image = wantsImage ? await saveChatImage(body.image) : null;
  if (wantsImage && !image) return NextResponse.json({ error: "That photo could not be saved. Try a smaller one." }, { status: 400 });
  if (!text && !image) return NextResponse.json({ error: "Type a message first (under 2000 characters)." }, { status: 400 });
  const actor = memberActor(member);
  const row = await postChatMessage({ actor, text, replyToId: typeof body.replyToId === "number" ? body.replyToId : null, image });
  return NextResponse.json({ message: (await chatViews([row], actor))[0] });
}
