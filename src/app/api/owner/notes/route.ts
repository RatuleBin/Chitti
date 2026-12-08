import { NextResponse, type NextRequest } from "next/server";
import { createOwnerNote, listOwnerNotes, validateOwnerNote } from "@/lib/owner-notes";

export const dynamic = "force-dynamic";

/** The owner's private notes. Behind the admin sign-in like every other /api route. */
export async function GET() {
  return NextResponse.json({ notes: await listOwnerNotes() });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateOwnerNote(body);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const note = await createOwnerNote(v.data);
  return NextResponse.json({ note }, { status: 201 });
}
