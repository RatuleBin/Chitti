import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { clients, members } from "@/db/schema";
import { PROJECT_STATUSES, createProject, listProjects, validateProject } from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import { zonedNow } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureDb();
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  const sp = req.nextUrl.searchParams;
  const clientId = Number(sp.get("clientId"));
  const status = sp.get("status") ?? undefined;
  if (status && !(PROJECT_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: `Status must be one of: ${PROJECT_STATUSES.join(", ")}.` }, { status: 400 });
  }
  const projects = await listProjects(today, {
    clientId: Number.isInteger(clientId) && clientId > 0 ? clientId : undefined,
    status: status || undefined,
  });
  return NextResponse.json({ projects, today });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateProject(body);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });

  if (v.data.clientId) {
    const [c] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, v.data.clientId)).limit(1);
    if (!c) return NextResponse.json({ error: "That client no longer exists — pick another one." }, { status: 400 });
  }
  if (v.data.leadId) {
    const [m] = await db.select({ id: members.id }).from(members).where(eq(members.id, v.data.leadId)).limit(1);
    if (!m) return NextResponse.json({ error: "That teammate is no longer on the team." }, { status: 400 });
  }

  const project = await createProject(v.data);
  const s = await getSettings();
  const today = zonedNow(s.timezone).date;
  const [detail] = (await listProjects(today)).filter((p) => p.id === project.id);
  return NextResponse.json({ project: detail ?? project }, { status: 201 });
}
