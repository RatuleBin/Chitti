import { NextResponse, type NextRequest } from "next/server";
import { chatRoster, chittiReplyTo, listChat, postChat, validChatText } from "@/lib/chat";
import { jobTitleOf } from "@/lib/job-title";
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
  const s = await getSettings();
  const since = Number(req.nextUrl.searchParams.get("since")) || 0;
  // The people in the room come with the first load only; a poll just brings the new lines.
  const [messages, roster] = await Promise.all([listChat(since), since > 0 ? Promise.resolve(null) : chatRoster(s)]);
  return NextResponse.json({ messages, roster, viewer: { kind: "member", name: member.name, role: jobTitleOf(member) } });
}

/** A teammate's line in the chat; Chitti answers here when the message is for it. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { token } = await ctx.params;
  const member = await findPortalMember(token);
  if (!member) return NextResponse.json({ error: "This link is not active any more." }, { status: 404 });
  if (!rateLimit(`portal-chat:${member.id}`, 30, 60_000).ok) {
    return NextResponse.json({ error: "Too many messages, wait a minute and try again." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const text = validChatText(body.text);
  if (!text) return NextResponse.json({ error: "Type a message first (under 2000 characters)." }, { status: 400 });
  const s = await getSettings();
  const message = await postChat({ authorKind: "member", memberId: member.id, name: member.name, role: jobTitleOf(member), content: text });

  let reply: Awaited<ReturnType<typeof postChat>> | null = null;
  try {
    const answer = await chittiReplyTo(text, member);
    if (answer) reply = await postChat({ authorKind: "chitti", name: s.assistantName, role: "Team assistant", content: answer });
  } catch (err) {
    console.error("[chitti] chat reply failed:", err instanceof Error ? err.message : err);
  }
  return NextResponse.json({ message, reply });
}
