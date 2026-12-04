import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ensureDb } from "@/db";
import { deployTargets } from "@/db/schema";
import {
  generateWebhookSecret,
  listDeployments,
  listDeployTargets,
  reapStaleDeployments,
  rollbackDeployTarget,
  triggerDeployment,
} from "@/lib/deployer";
import { sanitizeHumanText } from "@/lib/humanize";
import { getSettings, ownerLabel } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureDb();
  await reapStaleDeployments().catch(() => undefined);
  const [targets, runs] = await Promise.all([listDeployTargets(), listDeployments(30)]);
  return NextResponse.json({ targets, deployments: runs });
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "create_target";
  const s = await getSettings();

  if (action === "deploy") {
    const targetId = Number(body.targetId) || undefined;
    if (targetId) {
      const targets = await listDeployTargets();
      if (!targets.some((t) => t.id === targetId)) {
        return NextResponse.json({ error: "That deploy target no longer exists." }, { status: 404 });
      }
    }
    const commitSha = typeof body.commitSha === "string" ? body.commitSha.trim() : undefined;
    const commitMessage = typeof body.commitMessage === "string" ? body.commitMessage.trim() : undefined;
    try {
      const deployment = await triggerDeployment({
        targetId,
        triggeredBy: "manual",
        actor: ownerLabel(s),
        commitSha,
        commitMessage,
      });
      const targets = await listDeployTargets();
      return NextResponse.json({ deployment, targets });
    } catch (err) {
      console.error("[chitti] deploy trigger failed:", err);
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not start the deployment." },
        { status: 500 },
      );
    }
  }

  if (action === "rollback") {
    const targetId = Number(body.targetId) || undefined;
    if (targetId) {
      const targets = await listDeployTargets();
      if (!targets.some((t) => t.id === targetId)) {
        return NextResponse.json({ error: "That deploy target no longer exists." }, { status: 404 });
      }
    }
    try {
      const deployment = await rollbackDeployTarget(targetId, ownerLabel(s));
      const targets = await listDeployTargets();
      return NextResponse.json({ deployment, targets });
    } catch (err) {
      console.error("[chitti] rollback failed:", err);
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not start the rollback." },
        { status: 500 },
      );
    }
  }

  // Create new deploy target
  const name = typeof body.name === "string" ? sanitizeHumanText(body.name.trim()).slice(0, 80) : "";
  if (!name) {
    return NextResponse.json({ error: "Enter a project or service name." }, { status: 400 });
  }

  const provider =
    typeof body.provider === "string" && ["webhook", "vercel", "railway", "render", "coolify", "self_update"].includes(body.provider)
      ? body.provider
      : "webhook";

  const [created] = await db
    .insert(deployTargets)
    .values({
      name,
      repoUrl: typeof body.repoUrl === "string" ? body.repoUrl.trim().slice(0, 300) : "",
      branch: typeof body.branch === "string" && body.branch.trim() ? body.branch.trim().slice(0, 80) : "main",
      environment:
        typeof body.environment === "string" && body.environment.trim()
          ? body.environment.trim().slice(0, 40)
          : "production",
      provider,
      deployHookUrl: typeof body.deployHookUrl === "string" ? body.deployHookUrl.trim().slice(0, 500) : "",
      deployCommand: typeof body.deployCommand === "string" ? body.deployCommand.trim().slice(0, 500) : "",
      healthcheckUrl: typeof body.healthcheckUrl === "string" ? body.healthcheckUrl.trim().slice(0, 500) : "",
      autoDeploy: body.autoDeploy !== false,
      autoRollback: body.autoRollback !== false,
      notifyTeam: body.notifyTeam !== false,
      webhookSecret: generateWebhookSecret(),
      lastStatus: "idle",
    })
    .returning();

  return NextResponse.json({ target: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  await ensureDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid deploy target id." }, { status: 400 });
  }

  const patch: Partial<typeof deployTargets.$inferInsert> = {};
  if (typeof body.name === "string" && body.name.trim()) patch.name = sanitizeHumanText(body.name.trim()).slice(0, 80);
  if (typeof body.repoUrl === "string") patch.repoUrl = body.repoUrl.trim().slice(0, 300);
  if (typeof body.branch === "string" && body.branch.trim()) patch.branch = body.branch.trim().slice(0, 80);
  if (typeof body.environment === "string" && body.environment.trim()) patch.environment = body.environment.trim().slice(0, 40);
  if (typeof body.provider === "string") patch.provider = body.provider.trim().slice(0, 40);
  if (typeof body.deployHookUrl === "string") patch.deployHookUrl = body.deployHookUrl.trim().slice(0, 500);
  if (typeof body.deployCommand === "string") patch.deployCommand = body.deployCommand.trim().slice(0, 500);
  if (typeof body.healthcheckUrl === "string") patch.healthcheckUrl = body.healthcheckUrl.trim().slice(0, 500);
  if (typeof body.autoDeploy === "boolean") patch.autoDeploy = body.autoDeploy;
  if (typeof body.autoRollback === "boolean") patch.autoRollback = body.autoRollback;
  if (typeof body.notifyTeam === "boolean") patch.notifyTeam = body.notifyTeam;

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "Nothing to update — check the values you sent." }, { status: 400 });
  }

  const [updated] = await db.update(deployTargets).set(patch).where(eq(deployTargets.id, id)).returning();
  if (!updated) return NextResponse.json({ error: "Deploy target not found." }, { status: 404 });
  return NextResponse.json({ target: updated });
}

export async function DELETE(req: NextRequest) {
  await ensureDb();
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await db.delete(deployTargets).where(eq(deployTargets.id, id));
  return NextResponse.json({ ok: true });
}
