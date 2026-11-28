import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ensureDb } from "@/db";
import { listDeployTargets, triggerDeployment } from "@/lib/deployer";

export const dynamic = "force-dynamic";

function verifyGithubSignature(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!secret) return true;
  if (!signatureHeader) return false;
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  try {
    return crypto.timingSafeEqual(Buffer.from(signatureHeader), Buffer.from(expected));
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  await ensureDb();
  const rawBody = await req.text();
  let payload: Record<string, unknown> = {};
  try {
    payload = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const targetIdParam = req.nextUrl.searchParams.get("targetId");
  const secretParam = req.nextUrl.searchParams.get("secret") || req.headers.get("x-deploy-secret") || "";
  const ghSignature = req.headers.get("x-hub-signature-256");
  const ghEvent = req.headers.get("x-github-event") || "push";

  if (ghEvent === "ping") {
    return NextResponse.json({ ok: true, message: "Chitti Auto Deploy webhook connected." });
  }

  const targets = await listDeployTargets();
  if (!targets.length) {
    return NextResponse.json({ error: "No deploy targets configured" }, { status: 404 });
  }

  // Extract GitHub / GitLab / generic push metadata
  const ref = typeof payload.ref === "string" ? payload.ref : "";
  const pushedBranch = ref.startsWith("refs/heads/")
    ? ref.slice("refs/heads/".length)
    : typeof payload.branch === "string"
      ? payload.branch
      : "";

  const repoObj = payload.repository && typeof payload.repository === "object" ? (payload.repository as Record<string, unknown>) : {};
  const repoFullName = typeof repoObj.full_name === "string" ? repoObj.full_name : "";
  const repoHtmlUrl = typeof repoObj.html_url === "string" ? repoObj.html_url : "";

  const headCommit =
    payload.head_commit && typeof payload.head_commit === "object"
      ? (payload.head_commit as Record<string, unknown>)
      : {};
  const commitSha =
    (typeof headCommit.id === "string" && headCommit.id) ||
    (typeof payload.after === "string" && payload.after) ||
    (typeof payload.commit === "string" && payload.commit) ||
    "";
  const commitMessage =
    (typeof headCommit.message === "string" && headCommit.message) ||
    (typeof payload.message === "string" && payload.message) ||
    "";

  const pusherObj = payload.pusher && typeof payload.pusher === "object" ? (payload.pusher as Record<string, unknown>) : {};
  const senderObj = payload.sender && typeof payload.sender === "object" ? (payload.sender as Record<string, unknown>) : {};
  const actor =
    (typeof pusherObj.name === "string" && pusherObj.name) ||
    (typeof senderObj.login === "string" && senderObj.login) ||
    (typeof payload.actor === "string" && payload.actor) ||
    "GitHub Push";

  // Match target(s)
  const matched = targets.filter((t) => {
    if (targetIdParam && Number(targetIdParam) === t.id) return true;
    if (targetIdParam) return false;
    if (!t.autoDeploy) return false;
    if (pushedBranch && t.branch && pushedBranch !== t.branch) return false;
    if (repoFullName && t.repoUrl && !t.repoUrl.toLowerCase().includes(repoFullName.toLowerCase())) return false;
    if (repoHtmlUrl && t.repoUrl && t.repoUrl.toLowerCase() !== repoHtmlUrl.toLowerCase()) return false;
    return true;
  });

  if (!matched.length) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: `No auto deploy target matched branch "${pushedBranch || "default"}".`,
    });
  }

  const runs = [];
  for (const target of matched) {
    // Authenticate either via ?secret= / x-deploy-secret or GitHub HMAC signature
    const secretOk =
      !target.webhookSecret ||
      secretParam === target.webhookSecret ||
      verifyGithubSignature(rawBody, ghSignature, target.webhookSecret);

    if (!secretOk) {
      return NextResponse.json({ error: "Invalid webhook secret or signature" }, { status: 401 });
    }

    if (!target.autoDeploy && !targetIdParam) continue;

    const dep = await triggerDeployment({
      targetId: target.id,
      triggeredBy: "webhook",
      actor,
      commitSha,
      commitMessage,
      branch: pushedBranch || target.branch,
    });
    runs.push(dep);
  }

  return NextResponse.json({ ok: true, triggered: runs.length, deployments: runs });
}
