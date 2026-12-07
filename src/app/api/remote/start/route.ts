import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import { members } from "@/db/schema";
import { firstName, logActivity, sendToMember } from "@/lib/data";
import { startSession } from "@/lib/remote";
import { agentDownloadUrl } from "@/lib/remoteDownload";

export const dynamic = "force-dynamic";

/** Owner asks for control of a machine: mint the pairing code the agent will ask for. */
export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const memberId = Number(body.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) {
    return NextResponse.json({ ok: false, error: "Pick a teammate first" }, { status: 400 });
  }
  const [member] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
  if (!member) return NextResponse.json({ ok: false, error: "That teammate no longer exists" }, { status: 404 });

  const session = startSession({ memberId: member.id, memberName: member.name });
  await logActivity("support", `Started a control session for ${member.name}`);

  // One tap for the teammate: the code and where to get the agent, in the chat they already read.
  let delivered = false;
  if (body.send === true && member.phone) {
    const download = agentDownloadUrl();
    const text = [
      `Hi ${firstName(member.name)}, I need to take control of your PC for a few minutes.`,
      `1. Download the Chitti agent once: ${download}`,
      `2. Run it and type this code: ${session.code}`,
      "3. Keep the window open — I can use your mouse and keyboard while it runs. Closing it stops everything.",
      "The code expires in 10 minutes; nothing stays installed, you can delete the file when we are done.",
    ].join("\n");
    const msg = await sendToMember(member, text, "manual", { remote: true }).catch(() => null);
    delivered = Boolean(msg && (msg.delivery === "sent" || msg.delivery === "simulated"));
  }
  return NextResponse.json({
    ok: true,
    token: session.token,
    code: session.code,
    expiresAt: session.expiresAt,
    memberName: member.name,
    phone: member.phone,
    downloadUrl: agentDownloadUrl(),
    viewerUrl: `/remote/${session.token}`,
    delivered,
  });
}
