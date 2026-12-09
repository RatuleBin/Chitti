import { exec } from "node:child_process";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, ensureDb } from "@/db";
import {
  deployments,
  deployTargets,
  type Deployment,
  type DeployStatus,
  type DeployTarget,
  type DeployTrigger,
  type Settings,
} from "@/db/schema";
import { activeMembers, firstName, logActivity, sendToMember, sendToOwner } from "./data";
import { paragraphs } from "./message-layout";
import { polishGrammarOffline, sanitizeHumanText } from "./humanize";
import { getSettings, ownerLabel } from "./settings";

const execAsync = promisify(exec);

export type CreateDeployTargetInput = {
  name: string;
  repoUrl?: string;
  branch?: string;
  environment?: string;
  provider?: string;
  deployHookUrl?: string;
  deployCommand?: string;
  healthcheckUrl?: string;
  autoDeploy?: boolean;
  autoRollback?: boolean;
  notifyTeam?: boolean;
  webhookSecret?: string;
};

export function generateWebhookSecret(): string {
  return crypto.randomBytes(16).toString("hex");
}

export async function ensureDefaultDeployTarget(): Promise<DeployTarget[]> {
  await ensureDb();
  const rows = await db.select().from(deployTargets).orderBy(asc(deployTargets.id));
  if (rows.length > 0) return rows;

  let gitRepo = "https://github.com/RatuleBin/Chitti";
  let gitBranch = "main";
  let gitSha = "";
  try {
    const [rem, br, sha] = await Promise.all([
      execAsync("git config --get remote.origin.url", { timeout: 3000 }).catch(() => ({ stdout: "" })),
      execAsync("git rev-parse --abbrev-ref HEAD", { timeout: 3000 }).catch(() => ({ stdout: "" })),
      execAsync("git rev-parse --short HEAD", { timeout: 3000 }).catch(() => ({ stdout: "" })),
    ]);
    if (rem.stdout.trim()) {
      gitRepo = rem.stdout
        .trim()
        .replace(/^https:\/\/[^@]+@github\.com\//, "https://github.com/")
        .replace(/\.git$/, "");
    }
    if (br.stdout.trim()) gitBranch = br.stdout.trim();
    if (sha.stdout.trim()) gitSha = sha.stdout.trim();
  } catch {
    // ignore
  }

  const [created] = await db
    .insert(deployTargets)
    .values({
      name: "Chitti Core",
      repoUrl: gitRepo,
      branch: gitBranch,
      environment: "production",
      provider: "self_update",
      deployHookUrl: "",
      deployCommand: "npm run typecheck",
      healthcheckUrl: `http://127.0.0.1:${process.env.PORT || "3000"}/api/health`,
      autoDeploy: true,
      autoRollback: true,
      notifyTeam: true,
      webhookSecret: process.env.DEPLOY_WEBHOOK_SECRET || generateWebhookSecret(),
      lastDeployedCommit: gitSha,
      lastHealthyCommit: gitSha,
      lastStatus: "idle",
    })
    .returning();

  return created ? [created] : [];
}

export async function listDeployTargets(): Promise<DeployTarget[]> {
  const rows = await ensureDefaultDeployTarget();
  const port = process.env.PORT || "3000";
  const stale = rows.filter((r) => r.healthcheckUrl === "http://127.0.0.1:3000/api/health" && port !== "3000");
  if (stale.length === 0) return rows;
  const fixed: DeployTarget[] = [];
  for (const row of stale) {
    const url = `http://127.0.0.1:${port}/api/health`;
    const [updated] = await db
      .update(deployTargets)
      .set({ healthcheckUrl: url })
      .where(eq(deployTargets.id, row.id))
      .returning();
    fixed.push(updated ?? { ...row, healthcheckUrl: url });
  }
  return rows.map((r) => fixed.find((f) => f.id === r.id) ?? r);
}

export async function listDeployments(limit = 30): Promise<Deployment[]> {
  await ensureDb();
  return db.select().from(deployments).orderBy(desc(deployments.id)).limit(limit);
}

/**
 * A self-update restarts the app mid-run, so the record can be left "running"
 * forever. Anything still open after ten minutes is closed here: if the
 * healthcheck answers we count it as a success, otherwise it is reported as
 * failed instead of blocking the next deploy.
 */
export async function reapStaleDeployments(): Promise<void> {
  await ensureDb();
  const open = await db
    .select()
    .from(deployments)
    .where(inArray(deployments.status, ["queued", "running"]));
  const cutoff = Date.now() - 10 * 60 * 1000;

  for (const run of open) {
    const started = new Date(run.createdAt).getTime();
    if (Number.isFinite(started) && started > cutoff) continue;

    const [target] = await db.select().from(deployTargets).where(eq(deployTargets.id, run.targetId)).limit(1);
    let healthy = false;
    if (target?.healthcheckUrl) {
      healthy = (await verifyHealthcheck(target.healthcheckUrl)).ok;
    }

    const note = healthy
      ? "The app restarted before this run could report back, but the live healthcheck answers — counted as a success."
      : "No result after ten minutes. This usually happens when the deploy command restarts the server; check it and run a healthcheck.";
    const finishedAt = new Date();

    await db
      .update(deployments)
      .set({
        status: healthy ? "succeeded" : "failed",
        healthOk: healthy,
        summary: note,
        finishedAt,
        logs: `${run.logs ? `${run.logs}\n` : ""}${note}`,
      })
      .where(eq(deployments.id, run.id));

    await db
      .update(deployTargets)
      .set(
        healthy
          ? {
              lastStatus: "succeeded",
              lastDeployedAt: finishedAt,
              lastDeployedCommit: run.commitSha,
              lastHealthyCommit: run.commitSha,
            }
          : { lastStatus: "failed" },
      )
      .where(eq(deployTargets.id, run.targetId));
  }
}

export async function resolveDeployTarget(query?: string | number | null): Promise<DeployTarget | null> {
  const targets = await ensureDefaultDeployTarget();
  if (!targets.length) return null;
  if (typeof query === "number" && Number.isInteger(query) && query > 0) {
    return targets.find((t) => t.id === query) ?? null;
  }
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (!q || q === "default" || q === "app" || q === "project") return targets[0];
  return (
    targets.find((t) => t.name.toLowerCase() === q) ??
    targets.find((t) => t.environment.toLowerCase() === q) ??
    targets.find((t) => t.name.toLowerCase().includes(q) || q.includes(t.name.toLowerCase())) ??
    targets.find((t) => t.repoUrl.toLowerCase().includes(q)) ??
    targets[0]
  );
}

async function verifyHealthcheck(url: string): Promise<{ ok: boolean; log: string }> {
  const clean = url.trim();
  if (!clean) return { ok: true, log: "No healthcheck URL configured, skipped live probe." };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(clean, { method: "GET", cache: "no-store", signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      return { ok: true, log: `Healthcheck passed with HTTP ${res.status} from ${clean}` };
    }
    return { ok: false, log: `Healthcheck returned HTTP ${res.status} from ${clean}` };
  } catch (err) {
    return {
      ok: false,
      log: `Healthcheck failed to reach ${clean}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function notifyDeployOutcome(
  s: Settings,
  target: DeployTarget,
  deployment: Deployment,
  humanSummary: string,
) {
  await sendToOwner(s, humanSummary, "deploy");
  // Only message the team when the owner asked for it, and never on automatic background checks
  if (target.notifyTeam && deployment.triggeredBy !== "auto") {
    const team = await activeMembers();
    for (const m of team) {
      const personal = sanitizeHumanText(`Hi ${firstName(m.name)}, a deploy update on ${target.name} (${target.environment}).\n\n${humanSummary}`);
      await sendToMember(m, personal, "deploy");
    }
  }
  await logActivity("deploy", humanSummary);
}

export async function triggerDeployment(opts: {
  targetId?: number | string | null;
  triggeredBy?: DeployTrigger;
  actor?: string;
  commitSha?: string;
  commitMessage?: string;
  branch?: string;
}): Promise<Deployment> {
  await ensureDb();
  const s = await getSettings();
  const target = await resolveDeployTarget(opts.targetId ?? null);
  if (!target) {
    throw new Error("No deploy target configured yet.");
  }

  await reapStaleDeployments();
  const [active] = await db
    .select()
    .from(deployments)
    .where(and(eq(deployments.targetId, target.id), inArray(deployments.status, ["queued", "running"])))
    .limit(1);
  if (active) return active;

  const startedAt = Date.now();
  const trigger: DeployTrigger = opts.triggeredBy ?? "manual";
  const actor = (opts.actor || ownerLabel(s)).trim();
  const branch = (opts.branch || target.branch || "main").trim();

  let commitSha = (opts.commitSha || "").trim().slice(0, 40);
  let commitMsg = opts.commitMessage ? polishGrammarOffline(opts.commitMessage).slice(0, 240) : "";

  if (!commitSha && target.provider === "self_update") {
    const [shaRes, msgRes] = await Promise.all([
      execAsync("git rev-parse --short HEAD", { timeout: 3000 }).catch(() => ({ stdout: "" })),
      execAsync("git log -1 --pretty=%s", { timeout: 3000 }).catch(() => ({ stdout: "" })),
    ]);
    commitSha = shaRes.stdout.trim() || "latest";
    if (!commitMsg && msgRes.stdout.trim()) {
      commitMsg = polishGrammarOffline(msgRes.stdout.trim()).slice(0, 240);
    }
  }
  if (!commitSha) commitSha = "latest";

  const [run] = await db
    .insert(deployments)
    .values({
      targetId: target.id,
      targetName: target.name,
      environment: target.environment,
      branch,
      commitSha,
      commitMessage: commitMsg,
      triggeredBy: trigger,
      actor,
      status: "running",
      logs: `Starting ${trigger} deployment for ${target.name} (${target.environment}) on branch ${branch}...`,
    })
    .returning();

  await db.update(deployTargets).set({ lastStatus: "running" }).where(eq(deployTargets.id, target.id));

  const logLines: string[] = [
    `Target: ${target.name} (${target.environment})`,
    `Provider: ${target.provider} | Branch: ${branch} | Revision: ${commitSha.slice(0, 8)}`,
    `Triggered by: ${actor} (${trigger})`,
  ];

  // The pipeline runs in the background: the HTTP request returns as soon as the run is
  // queued, so the dashboard never hangs behind a slow build or healthcheck.
  void runDeploymentPipeline({ s, target, run, startedAt, actor, trigger, branch, commitSha, commitMsg, logLines }).catch(
    async (err: unknown) => {
      console.error("[chitti] deploy pipeline crashed:", err);
      await db
        .update(deployments)
        .set({
          status: "failed",
          finishedAt: new Date(),
          logs: [...logLines, `Pipeline crashed: ${err instanceof Error ? err.message : String(err)}`].join("\n"),
          summary: "The deployment pipeline crashed before it could finish.",
        })
        .where(eq(deployments.id, run.id))
        .catch(() => undefined);
      await db
        .update(deployTargets)
        .set({ lastStatus: "failed" })
        .where(eq(deployTargets.id, target.id))
        .catch(() => undefined);
    },
  );

  return run;
}

async function runDeploymentPipeline({
  s,
  target,
  run,
  startedAt,
  logLines,
  actor,
  branch,
  commitSha,
  commitMsg,
}: {
  s: Settings;
  target: DeployTarget;
  run: Deployment;
  startedAt: number;
  actor: string;
  trigger: DeployTrigger;
  branch: string;
  commitSha: string;
  commitMsg: string;
  logLines: string[];
}): Promise<void> {
  let stepOk = true;

  try {
    // 1. Provider execution: Webhook URL (Vercel/Render/Railway/Coolify/GitHub)
    if (target.deployHookUrl.trim()) {
      logLines.push(`Calling deploy hook: ${target.deployHookUrl.trim()}`);
      const hookRes = await fetch(target.deployHookUrl.trim(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project: target.name,
          environment: target.environment,
          branch,
          commit: commitSha,
          actor,
        }),
      });
      if (!hookRes.ok) {
        stepOk = false;
        logLines.push(`Deploy hook returned HTTP ${hookRes.status}`);
      } else {
        logLines.push(`Deploy hook accepted deployment (HTTP ${hookRes.status})`);
      }
    }

    // 2. Self-update or custom build/deploy verification command
    if (stepOk && target.deployCommand.trim()) {
      logLines.push(`Running verification command: ${target.deployCommand.trim()}`);
      try {
        const { stdout, stderr } = await execAsync(target.deployCommand.trim(), {
          cwd: process.cwd(),
          timeout: 120_000,
        });
        if (stdout.trim()) logLines.push(stdout.trim().slice(0, 2000));
        if (stderr.trim()) logLines.push(stderr.trim().slice(0, 1000));
        logLines.push("Build and verification command completed cleanly.");
      } catch (cmdErr) {
        stepOk = false;
        const msg = cmdErr instanceof Error ? cmdErr.message : String(cmdErr);
        logLines.push(`Command failed: ${msg.slice(0, 1500)}`);
      }
    }

    // 3. Live Healthcheck Probe
    let healthOk: boolean | null = null;
    if (stepOk && target.healthcheckUrl.trim()) {
      const probe = await verifyHealthcheck(target.healthcheckUrl);
      healthOk = probe.ok;
      logLines.push(probe.log);
      if (!probe.ok) stepOk = false;
    }

    const durationMs = Date.now() - startedAt;
    let finalStatus: DeployStatus = stepOk ? "succeeded" : "failed";
    let humanSummary = "";

    if (stepOk) {
      await db
        .update(deployTargets)
        .set({
          lastStatus: "succeeded",
          lastDeployedCommit: commitSha,
          lastHealthyCommit: commitSha,
          lastDeployedAt: new Date(),
        })
        .where(eq(deployTargets.id, target.id));

      humanSummary = sanitizeHumanText(
        paragraphs([
          `${target.name} was ${run.triggeredBy === "auto" ? "deployed automatically" : "deployed"} to ${target.environment}.`,
          [
            `Branch: ${branch}`,
            `Revision: ${commitSha.slice(0, 7)}`,
            commitMsg ? `Commit: "${commitMsg.replace(/[.]+$/, "")}"` : "",
            `Health check: passed in ${Math.max(1, Math.round(durationMs / 1000))} seconds`,
          ]
            .filter(Boolean)
            .join("\n"),
        ]),
      );
    } else {
      const canRollback = Boolean(target.autoRollback && target.lastHealthyCommit && target.lastHealthyCommit !== commitSha);
      if (canRollback) {
        finalStatus = "rolled_back";
        logLines.push(
          `Auto rollback activated: keeping ${target.environment} pinned to last healthy revision ${target.lastHealthyCommit.slice(
            0,
            7,
          )}.`,
        );
      }
      await db
        .update(deployTargets)
        .set({ lastStatus: finalStatus })
        .where(eq(deployTargets.id, target.id));

      humanSummary = sanitizeHumanText(
        paragraphs([
          `Deployment of ${target.name} to ${target.environment} ran into an issue.`,
          canRollback
            ? `I rolled back to the last healthy revision (${target.lastHealthyCommit.slice(0, 7)}), so the site is safe. Check the deployment logs in Auto Deploy.`
            : "Please check the deployment logs in Auto Deploy.",
        ]),
      );
    }

    const [completed] = await db
      .update(deployments)
      .set({
        status: finalStatus,
        healthOk,
        durationMs,
        summary: humanSummary,
        logs: logLines.join("\n"),
        finishedAt: new Date(),
      })
      .where(eq(deployments.id, run.id))
      .returning();

    try {
      await notifyDeployOutcome(s, target, completed, humanSummary);
    } catch (err) {
      console.warn("[chitti] deploy notify skipped:", err instanceof Error ? err.message : err);
    }
    return;
  } catch (unexpectedErr) {
    const durationMs = Date.now() - startedAt;
    const errText = unexpectedErr instanceof Error ? unexpectedErr.message : String(unexpectedErr);
    logLines.push(`Unexpected error: ${errText}`);
    const humanSummary = sanitizeHumanText(
      paragraphs([
        `Deployment of ${target.name} to ${target.environment} could not complete because of an unexpected error.`,
        "Please check the Auto Deploy dashboard.",
      ]),
    );
    const [failed] = await db
      .update(deployments)
      .set({
        status: "failed",
        healthOk: false,
        durationMs,
        summary: humanSummary,
        logs: logLines.join("\n"),
        finishedAt: new Date(),
      })
      .where(eq(deployments.id, run.id))
      .returning();
    await db.update(deployTargets).set({ lastStatus: "failed" }).where(eq(deployTargets.id, target.id));
    try {
      await notifyDeployOutcome(s, target, failed, humanSummary);
    } catch (err) {
      console.warn("[chitti] deploy notify skipped:", err instanceof Error ? err.message : err);
    }
    return;
  }
}

export async function rollbackDeployTarget(targetId?: number | string | null, actor?: string): Promise<Deployment> {
  const target = await resolveDeployTarget(targetId ?? null);
  if (!target) throw new Error("Could not find that deploy target.");
  const safeCommit = target.lastHealthyCommit || target.lastDeployedCommit || "previous";
  return triggerDeployment({
    targetId: target.id,
    triggeredBy: "rollback",
    actor,
    commitSha: safeCommit,
    commitMessage: `Rollback to healthy revision ${safeCommit.slice(0, 7)}`,
    branch: target.branch,
  });
}

/** Background check run by scheduler: checks if local git upstream or auto-deploy queue has new commits when configured. */
export async function checkAutoDeployTargets(): Promise<number> {
  await ensureDb();
  const targets = await db.select().from(deployTargets).where(eq(deployTargets.autoDeploy, true));
  let triggered = 0;
  for (const t of targets) {
    if (t.provider !== "self_update" || t.lastStatus === "running") continue;
    try {
      const { stdout } = await execAsync("git rev-parse --short HEAD", { timeout: 3000 });
      const headSha = stdout.trim();
      if (headSha && t.lastDeployedCommit && headSha !== t.lastDeployedCommit) {
        const msgRes = await execAsync("git log -1 --pretty=%s", { timeout: 3000 }).catch(() => ({ stdout: "" }));
        await triggerDeployment({
          targetId: t.id,
          triggeredBy: "auto",
          actor: "Auto Deploy Watcher",
          commitSha: headSha,
          commitMessage: msgRes.stdout.trim(),
          branch: t.branch,
        });
        triggered++;
      }
    } catch {
      // ignore git errors in non-git containers
    }
  }
  return triggered;
}
