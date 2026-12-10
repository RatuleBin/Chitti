import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ensureDb } from "@/db";
import { AUTH_COOKIE, isDashboardSession } from "@/lib/auth";
import { listDeployTargets, triggerDeployment } from "@/lib/deployer";
import { getSettings } from "@/lib/settings";

/** A target with no secret must still not be deployable by anyone who finds the URL. */
async function dashboardSession(req: NextRequest) {
  const s = await getSettings().catch(() => null);
  return isDashboardSession(req.cookies.get(AUTH_COOKIE)?.value, s?.adminPassword, s?.webhookSecret);
}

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
  const contentType = req.headers.get("content-type") || "";
  let payload: Record<string, unknown> = {};
  try {
    payload = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
  } catch {
    // GitHub defaults to form-encoded unless the webhook is set to application/json.
    const form = new URLSearchParams(rawBody);
    const inner = form.get("payload");
    try {
      payload = inner ? (JSON.parse(inner) as Record<string, unknown>) : Object.fromEntries(form);
    } catch {
      return NextResponse.json(
        { error: "Could not read the payload. Set the webhook content type to application/json." },
        { status: 400 },
      );
    }
    if (!inner && !Object.keys(payload).length) {
      return NextResponse.json(
        { error: "Could not read the payload. Set the webhook content type to application/json." },
        { status: 400 },
      );
    }
    if (contentType.includes("application/x-www-form-urlencoded")) {
      console.log("[chitti] deploy webhook received a form-encoded payload — JSON is the recommended content type.");
    }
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

  const looksLikePush =
    "ref" in payload ||
    "repository" in payload ||
    "head_commit" in payload ||
    "after" in payload ||
    "branch" in payload ||
    "zen" in payload;
  if (!looksLikePush) {
    return NextResponse.json(
      { error: "Unrecognised payload. Point GitHub at this URL with content type application/json." },
      { status: 400 },
    );
  }

  // Tags and release events should never trigger a deploy.
  if (ref && !ref.startsWith("refs/heads/")) {
    return NextResponse.json({ ok: true, skipped: true, reason: `Ignored ${ref} — only branch pushes deploy.` });
  }

  const normalizeRepo = (value: string) => value.trim().toLowerCase().replace(/\.git$/, "").replace(/\/+$/, "");
  const repoMatches = (targetRepo: string) => {
    if (!targetRepo) return true;
    const known = normalizeRepo(targetRepo);
    if (repoFullName && known.includes(repoFullName.toLowerCase())) return true;
    if (repoHtmlUrl && known === normalizeRepo(repoHtmlUrl)) return true;
    return !repoFullName && !repoHtmlUrl;
  };

  // Match target(s). A branch push never deploys a target pinned to another branch,
  // even when the URL names the target explicitly.
  const matched = targets.filter((t) => {
    if (targetIdParam && Number(targetIdParam) !== t.id) return false;
    if (!targetIdParam && !t.autoDeploy) return false;
    if (pushedBranch && t.branch && pushedBranch !== t.branch) return false;
    if (!repoMatches(t.repoUrl)) return false;
    return true;
  });

  if (!matched.length) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: `No auto deploy target matched this push (branch "${pushedBranch || "unknown"}"${repoFullName ? `, repo ${repoFullName}` : ""}). Check the target branch and repo URL.`,
    });
  }

  const runs = [];
  for (const target of matched) {
    // Authenticate either via ?secret= / x-deploy-secret, a GitHub HMAC signature, or a
    // signed-in dashboard. An empty secret used to mean "open to the internet", which let
    // anyone trigger the server command behind this target.
    const secretOk = target.webhookSecret
      ? secretParam === target.webhookSecret || verifyGithubSignature(rawBody, ghSignature, target.webhookSecret)
      : await dashboardSession(req);

    if (!secretOk) {
      return NextResponse.json({ error: "Invalid webhook secret or signature" }, { status: 401 });
    }

    if (!target.autoDeploy && !targetIdParam) continue;

    // Self-test from the dashboard: proves reachability, secret and branch match
    // without actually shipping a build.
    if (req.nextUrl.searchParams.get("test") === "1") {
      return NextResponse.json({
        ok: true,
        matched: true,
        target: target.name,
        branch: pushedBranch || target.branch,
        message: `Webhook accepted for ${target.name} on ${pushedBranch || target.branch}. A real push would start a deploy.`,
      });
    }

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
