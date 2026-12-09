import { NextResponse, type NextRequest } from "next/server";
import { chatRoster, listChat, ownerAskingChitti, postChat, validChatText } from "@/lib/chat";
import { runOwnerCommand } from "@/lib/manager";
import { parseOwnerCommand } from "@/lib/owner-commands";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

/** The team chat for the dashboard: the latest lines, the people in it, and who is viewing. */
export async function GET(req: NextRequest) {
  const s = await getSettings();
  const since = Number(req.nextUrl.searchParams.get("since")) || 0;
  // The people in the room come with the first load only; a poll just brings the new lines.
  const [messages, roster] = await Promise.all([listChat(since), since > 0 ? Promise.resolve(null) : chatRoster(s)]);
  return NextResponse.json({ messages, roster, viewer: { kind: "owner", name: s.ownerName, role: "Owner" } });
}

/**
 * The owner's line in the chat. A plain message is just a message; a request Chitti
 * understands (the same reading a WhatsApp message from the owner gets) is carried out and
 * answered here instead of on WhatsApp.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const text = validChatText(body.text);
  if (!text) return NextResponse.json({ error: "Type a message first (under 2000 characters)." }, { status: 400 });
  const s = await getSettings();
  const message = await postChat({ authorKind: "owner", name: s.ownerName, role: "Owner", content: text });

  let reply: Awaited<ReturnType<typeof postChat>> | null = null;
  try {
    const today = zonedNow(s.timezone).date;
    const kind = parseOwnerCommand(text, today).type;
    if (kind !== "unknown") {
      reply = await postChat({ authorKind: "chitti", name: s.assistantName, role: "Team assistant", content: await runOwnerCommand(s, text, today) });
    } else if (ownerAskingChitti(text)) {
      const help = [
        `Hi ${s.ownerName.trim().split(/\s+/)[0] || "there"}, here in the chat I can do what I do on WhatsApp:`,
        "How is the team doing. Who has not updated yet. Tell <name> or everyone something. Assign <name> to <task> by Friday.",
        "Polish: your draft. Remind me to call the client on Friday at 5pm. Send 8801712345678 your message.",
        "What should I watch. Review <task>. Check in with the team. Remind the team.",
      ].join("\n");
      reply = await postChat({ authorKind: "chitti", name: s.assistantName, role: "Team assistant", content: help });
    }
  } catch (err) {
    console.error("[chitti] chat reply failed:", err instanceof Error ? err.message : err);
  }
  return NextResponse.json({ message, reply });
}
