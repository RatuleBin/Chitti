import { NextResponse, type NextRequest } from "next/server";
import { askGonok, GONOK_NAME, GONOK_SUGGESTIONS, gonokBriefing, isGonokIntent, type GonokSubject } from "@/lib/gonok";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** What the dashboard needs to open the panel: the name and a few questions to start from. */
export async function GET() {
  return NextResponse.json({ name: GONOK_NAME, suggestions: GONOK_SUGGESTIONS });
}

/** One ask: a question answered from what Chitti knows, a command carried out through the same pipeline Chitti uses on WhatsApp, or the day's briefing when the panel opens. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { text?: unknown; context?: unknown; intent?: unknown; confirm?: unknown; briefing?: unknown };
  // What the last answer was about, kept by the browser: it lets "what should I do about it" work, without the server remembering anything.
  const context = readContext(body.context);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const wantsBriefing = body.briefing === true;
  if (!wantsBriefing && !text) return NextResponse.json({ ok: false, error: "Type a question first." }, { status: 400 });
  if (text.length > 500) return NextResponse.json({ ok: false, error: "One question at a time, please, in under 500 characters." }, { status: 400 });
  try {
    const s = await getSettings();
    const started = Date.now();
    // The panel opens with the briefing — no question needed, the day is already there.
    if (wantsBriefing) {
      const { answer, links, suggests } = await gonokBriefing(s);
      return NextResponse.json({ ok: true, intent: "briefing", answer, links, suggests, ms: Date.now() - started });
    }
    // The previous intent travels back with the question so "and tomorrow?" re-runs it on the new window.
    const previousIntent = isGonokIntent(body.intent) ? body.intent : null;
    const { intent, answer, links, subject, suggests, needsConfirm } = await askGonok(s, text, context, {
      confirm: body.confirm === true,
      previousIntent,
    });
    return NextResponse.json({ ok: true, intent, answer, links, subject, suggests, needsConfirm, ms: Date.now() - started });
  } catch (err) {
    console.error("[chitti] gonok could not answer:", err instanceof Error ? (err.stack ?? err.message) : err);
    return NextResponse.json({ ok: false, error: "That did not work. Please ask again." }, { status: 500 });
  }
}

/** Only a well-formed subject is accepted: a task, a teammate, a client or a project by id. */
function readContext(value: unknown): GonokSubject | null {
  if (!value || typeof value !== "object") return null;
  const v = value as { kind?: unknown; id?: unknown; name?: unknown };
  if (v.kind !== "task" && v.kind !== "member" && v.kind !== "client" && v.kind !== "project") return null;
  if (typeof v.id !== "number" || !Number.isInteger(v.id)) return null;
  if (typeof v.name !== "string") return null;
  return { kind: v.kind, id: v.id, name: v.name };
}
