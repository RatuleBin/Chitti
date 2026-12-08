import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { members } from "@/db/schema";
import {
  deleteRecording,
  openRecording,
  readRecording,
  recordingResponse,
  renameRecording,
  setRecordingMember,
} from "@/lib/recordings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const found = await openRecording(id);
  if (!found) return NextResponse.json({ error: "Recording not found." }, { status: 404 });

  return recordingResponse(req, found, {
    download: req.nextUrl.searchParams.get("download") === "1",
    cacheControl: "private, max-age=3600",
  });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { name?: string; memberId?: number | null };
  const wantsOwner = Object.prototype.hasOwnProperty.call(body, "memberId");
  const name = (body.name ?? "").trim();
  if (!name && !wantsOwner) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });

  let updated = await readRecording(id).then((found) => found?.recording ?? null);
  if (!updated) return NextResponse.json({ error: "Recording not found." }, { status: 404 });

  if (wantsOwner) {
    const memberId = Number(body.memberId);
    if (Number.isInteger(memberId) && memberId > 0) {
      const [member] = await db.select({ id: members.id }).from(members).where(eq(members.id, memberId)).limit(1);
      if (!member) return NextResponse.json({ error: "That teammate no longer exists." }, { status: 400 });
      updated = (await setRecordingMember(id, memberId)) ?? updated;
    } else {
      updated = (await setRecordingMember(id, null)) ?? updated;
    }
  }
  if (name) {
    updated = (await renameRecording(id, name)) ?? updated;
  }
  return NextResponse.json({ recording: updated });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const removed = await deleteRecording(id);
  if (!removed) return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
