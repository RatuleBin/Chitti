import { NextResponse } from "next/server";
import { db, ensureDb } from "@/db";
import { activity } from "@/db/schema";

export const dynamic = "force-dynamic";

/** Clears the activity feed. Handy after a demo or a round of testing. */
export async function DELETE() {
  await ensureDb();
  await db.delete(activity);
  return NextResponse.json({ ok: true });
}
