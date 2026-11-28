import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { memories } from "@/db/schema";
import { saveMemoryRule } from "@/lib/manager";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  const rows = await db.select().from(memories).orderBy(desc(memories.id)).limit(100);
  return NextResponse.json({ memories: rows });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!content) {
    return NextResponse.json({ error: "Enter a rule, preference, or team fact to remember." }, { status: 400 });
  }
  const category =
    typeof body.category === "string" && ["rule", "project", "preference", "policy"].includes(body.category)
      ? body.category
      : "rule";

  const created = await saveMemoryRule(category, content);
  return NextResponse.json({ memory: created }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  await ensureDb();
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await db.delete(memories).where(eq(memories.id, id));
  return NextResponse.json({ ok: true });
}
