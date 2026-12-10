import { NextResponse, type NextRequest } from "next/server";
import { archiveMemory, createMemory, listMemories } from "@/lib/memory";

export const dynamic = "force-dynamic";

/** What Chitti is keeping in mind. `?all=1` includes what was forgotten. */
export async function GET(req: NextRequest) {
  const all = req.nextUrl.searchParams.get("all") === "1";
  return NextResponse.json({ memories: await listMemories(all) });
}

/** "Remember that ..." typed on the Memory page. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { text?: unknown; kind?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length < 3) return NextResponse.json({ error: "Write what Chitti should keep in mind." }, { status: 400 });
  if (text.length > 500) return NextResponse.json({ error: "Keep it under 500 characters." }, { status: 400 });
  const memory = await createMemory({ text, kind: typeof body.kind === "string" ? body.kind : undefined, source: "dashboard" });
  return NextResponse.json({ memory }, { status: 201 });
}

/** Forget (`?id=`) or remember again (`?id=&restore=1`). */
export async function DELETE(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Which memory?" }, { status: 400 });
  const restore = req.nextUrl.searchParams.get("restore") === "1";
  const ok = await archiveMemory(id, !restore);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
