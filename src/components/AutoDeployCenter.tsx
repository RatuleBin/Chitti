"use client";

import { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  GitBranch,
  Globe,
  Loader2,
  Play,
  Plus,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import type { Deployment, DeployStatus, DeployTarget } from "@/db/schema";

const STATUS_STYLES: Record<DeployStatus | "idle", { label: string; badge: string }> = {
  idle: {
    label: "Ready",
    badge: "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200",
  },
  queued: {
    label: "Queued",
    badge: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200",
  },
  running: {
    label: "Deploying",
    badge: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200",
  },
  succeeded: {
    label: "Live & Healthy",
    badge: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20",
  },
  failed: {
    label: "Failed",
    badge: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20",
  },
  rolled_back: {
    label: "Auto Rolled Back",
    badge: "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-600/20",
  },
};

export default function AutoDeployCenter({ assistantName }: { assistantName: string }) {
  const [targets, setTargets] = useState<DeployTarget[]>([]);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [expandedRun, setExpandedRun] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [showNewForm, setShowNewForm] = useState(false);

  // New Target Form
  const [name, setName] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [environment, setEnvironment] = useState("production");
  const [provider, setProvider] = useState("webhook");
  const [deployHookUrl, setDeployHookUrl] = useState("");
  const [deployCommand, setDeployCommand] = useState("");
  const [healthcheckUrl, setHealthcheckUrl] = useState("");
  const [autoDeploy, setAutoDeploy] = useState(true);
  const [autoRollback, setAutoRollback] = useState(true);
  const [notifyTeam, setNotifyTeam] = useState(true);
  const [creating, setCreating] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [origin] = useState(() => (typeof window !== "undefined" ? window.location.origin : ""));

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/deploys", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { targets?: DeployTarget[]; deployments?: Deployment[] };
        if (!alive) return;
        setTargets(data.targets ?? []);
        setDeployments(data.deployments ?? []);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function refresh() {
    const res = await fetch("/api/deploys", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { targets?: DeployTarget[]; deployments?: Deployment[] };
    setTargets(data.targets ?? []);
    setDeployments(data.deployments ?? []);
  }

  /** The pipeline now runs in the background — poll until the run leaves "running". */
  async function waitForRun(id: number) {
    for (let attempt = 0; attempt < 60; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const res = await fetch("/api/deploys", { cache: "no-store" });
      if (!res.ok) continue;
      const data = (await res.json()) as { targets?: DeployTarget[]; deployments?: Deployment[] };
      setTargets(data.targets ?? []);
      setDeployments(data.deployments ?? []);
      const run = (data.deployments ?? []).find((d) => d.id === id);
      if (run && run.status !== "running") {
        setNotice(run.summary || `Deployment finished: ${run.status}.`);
        return;
      }
    }
    setNotice("Deployment is still running — open the run for details in a moment.");
  }

  async function runDeploy(target: DeployTarget) {
    setBusyId(target.id);
    setError(null);
    setNotice("Deployment queued — running the pipeline in the background…");
    try {
      const res = await fetch("/api/deploys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "deploy", targetId: target.id }),
      });
      const data = (await res.json()) as { deployment?: Deployment; error?: string };
      if (!res.ok || !data.deployment) {
        setError(data.error ?? "Could not trigger deployment.");
        setNotice(null);
        return;
      }
      setExpandedRun(data.deployment.id);
      await refresh();
      await waitForRun(data.deployment.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not trigger deployment.");
      setNotice(null);
    } finally {
      setBusyId(null);
    }
  }

  async function runRollback(target: DeployTarget) {
    setBusyId(target.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/deploys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rollback", targetId: target.id }),
      });
      const data = (await res.json()) as { deployment?: Deployment; error?: string };
      if (!res.ok || !data.deployment) {
        setError(data.error ?? "Rollback failed.");
        return;
      }
      setNotice("Rollback queued — verifying the healthy revision…");
      setExpandedRun(data.deployment.id);
      await refresh();
      await waitForRun(data.deployment.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rollback failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleSetting(
    target: DeployTarget,
    field: "autoDeploy" | "autoRollback" | "notifyTeam",
  ) {
    const nextVal = !target[field];
    const res = await fetch("/api/deploys", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: target.id, [field]: nextVal }),
    });
    if (res.ok) {
      const data = (await res.json()) as { target: DeployTarget };
      setTargets((prev) => prev.map((t) => (t.id === target.id ? data.target : t)));
    }
  }

  async function handleCreateTarget(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/deploys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_target",
          name: name.trim(),
          repoUrl: repoUrl.trim(),
          branch: branch.trim() || "main",
          environment: environment.trim() || "production",
          provider,
          deployHookUrl: deployHookUrl.trim(),
          deployCommand: deployCommand.trim(),
          healthcheckUrl: healthcheckUrl.trim(),
          autoDeploy,
          autoRollback,
          notifyTeam,
        }),
      });
      const data = (await res.json()) as { target?: DeployTarget; error?: string };
      if (!res.ok || !data.target) {
        setError(data.error ?? "Could not add deploy target.");
      } else {
        setTargets((prev) => [...prev, data.target!]);
        setName("");
        setRepoUrl("");
        setDeployHookUrl("");
        setDeployCommand("");
        setHealthcheckUrl("");
        setShowNewForm(false);
        setNotice(`Added "${data.target.name}" with Auto Deploy enabled.`);
      }
    } finally {
      setCreating(false);
    }
  }

  async function removeTarget(id: number) {
    const res = await fetch(`/api/deploys?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      setTargets((prev) => prev.filter((t) => t.id !== id));
    }
  }

  async function copyWebhookUrl(target: DeployTarget) {
    const base = origin || "https://your-chitti-domain.com";
    const url = `${base}/api/webhooks/deploy?targetId=${target.id}&secret=${target.webhookSecret}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(target.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-16 text-sm text-slate-500">
        <Loader2 className="mr-2 size-4 animate-spin text-emerald-600" />
        Loading Auto Deploy pipelines and release history...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Auto Deploy and Release Center
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Deploy automatically on every Git push or from chat, verify live healthchecks, auto roll back broken builds, and keep you and the team updated in human language.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700"
        >
          <Plus className="size-4" />
          {showNewForm ? "Close Form" : "Add Project Target"}
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {showNewForm && (
        <form
          onSubmit={handleCreateTarget}
          className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <h2 className="text-sm font-semibold text-slate-900">Connect a New Auto Deploy Target</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Project / Service name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Storefront Web or API"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
              >
                <option value="webhook">Deploy Hook (Vercel / Render / Railway / Coolify)</option>
                <option value="vercel">Vercel Deploy Hook</option>
                <option value="railway">Railway Webhook</option>
                <option value="render">Render Deploy Hook</option>
                <option value="coolify">Coolify Webhook</option>
                <option value="self_update">Local Server / Self Update Command</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Git Branch</label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Environment</label>
              <select
                value={environment}
                onChange={(e) => setEnvironment(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
              >
                <option value="production">production</option>
                <option value="staging">staging</option>
                <option value="preview">preview</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                GitHub Repo URL (for push matching)
              </label>
              <input
                type="text"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/org/repo"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Provider Deploy Hook URL (optional)
              </label>
              <input
                type="text"
                value={deployHookUrl}
                onChange={(e) => setDeployHookUrl(e.target.value)}
                placeholder="https://api.vercel.com/v1/integrations/deploy/..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Live Healthcheck URL (optional)
              </label>
              <input
                type="text"
                value={healthcheckUrl}
                onChange={(e) => setHealthcheckUrl(e.target.value)}
                placeholder="https://app.example.com/api/health"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Verification / Deploy Command (optional, for self hosted targets)
            </label>
            <input
              type="text"
              value={deployCommand}
              onChange={(e) => setDeployCommand(e.target.value)}
              placeholder="e.g. npm run typecheck && npm run build"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={autoDeploy}
                onChange={(e) => setAutoDeploy(e.target.checked)}
                className="size-4 rounded border-slate-300 text-emerald-600"
              />
              <span>Auto deploy on push</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={autoRollback}
                onChange={(e) => setAutoRollback(e.target.checked)}
                className="size-4 rounded border-slate-300 text-emerald-600"
              />
              <span>Auto rollback if healthcheck fails</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={notifyTeam}
                onChange={(e) => setNotifyTeam(e.target.checked)}
                className="size-4 rounded border-slate-300 text-emerald-600"
              />
              <span>Notify team on WhatsApp after deploy</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating || !name.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
              Save Auto Deploy Target
            </button>
          </div>
        </form>
      )}

      {/* Deploy Targets Cards */}
      <div className="grid gap-4 lg:grid-cols-2">
        {targets.map((t) => {
          const st = STATUS_STYLES[t.lastStatus] ?? STATUS_STYLES.idle;
          const isBusy = busyId === t.id || t.lastStatus === "running";
          return (
            <div
              key={t.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
            >
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Rocket className="size-4 text-emerald-600" />
                      <h3 className="text-base font-semibold text-slate-900">{t.name}</h3>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                        {t.environment}
                      </span>
                      <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", st.badge)}>
                        {st.label}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <GitBranch className="size-3.5" />
                        {t.branch}
                      </span>
                      {t.lastDeployedCommit && (
                        <span>Revision {t.lastDeployedCommit.slice(0, 7)}</span>
                      )}
                      {t.lastDeployedAt && <span>Deployed {timeAgo(t.lastDeployedAt)}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => runDeploy(t)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
                    >
                      {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
                      Deploy now
                    </button>
                    {t.lastHealthyCommit && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runRollback(t)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        title="Roll back to last healthy revision"
                      >
                        <RotateCcw className="size-3.5" />
                        Rollback
                      </button>
                    )}
                    {targets.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeTarget(t.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete target"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Toggle switches */}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => toggleSetting(t, "autoDeploy")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition",
                      t.autoDeploy
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                        : "bg-slate-50 text-slate-500 ring-slate-200",
                    )}
                  >
                    <ShieldCheck className="size-3.5" />
                    Auto deploy: {t.autoDeploy ? "On" : "Paused"}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSetting(t, "autoRollback")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition",
                      t.autoRollback
                        ? "bg-sky-50 text-sky-700 ring-sky-600/20"
                        : "bg-slate-50 text-slate-500 ring-slate-200",
                    )}
                  >
                    <RotateCcw className="size-3.5" />
                    Auto rollback: {t.autoRollback ? "On" : "Off"}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSetting(t, "notifyTeam")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition",
                      t.notifyTeam
                        ? "bg-amber-50 text-amber-800 ring-amber-600/20"
                        : "bg-slate-50 text-slate-500 ring-slate-200",
                    )}
                  >
                    <Globe className="size-3.5" />
                    WhatsApp updates: {t.notifyTeam ? "Team & You" : "Only You"}
                  </button>
                </div>
              </div>

              {/* GitHub Push Webhook URL */}
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <div className="min-w-0 truncate text-slate-600">
                  <span className="font-semibold text-slate-800">GitHub Push Webhook: </span>
                  <span className="font-mono text-[11px]">
                    /api/webhooks/deploy?targetId={t.id}&amp;secret={t.webhookSecret.slice(0, 8)}...
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => copyWebhookUrl(t)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                >
                  {copiedId === t.id ? (
                    <>
                      <Check className="size-3 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      Copy URL
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Chat tip */}
      <div className="rounded-2xl border border-slate-200/80 bg-slate-900 px-5 py-4 text-xs text-slate-200">
        <span className="font-semibold text-white">Deploy from WhatsApp or Chat: </span>
        Message {assistantName} anytime with{" "}
        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-emerald-300">deploy now</span>,{" "}
        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-emerald-300">deploy status</span>, or{" "}
        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-emerald-300">rollback production</span>{" "}
        and {assistantName} will run the pipeline, verify health, and report back in plain human prose.
      </div>

      {/* Deployment History & Live Logs */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <h2 className="text-base font-semibold text-slate-900">Recent Auto Deployments and Health Logs</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Every push, chat release, healthcheck verification, and automatic rollback is recorded here.
        </p>

        {deployments.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
            No deployments have run yet. Click <b>Deploy now</b> above or tell {assistantName} <b>deploy now</b> in chat to test your pipeline.
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {deployments.map((d) => {
              const st = STATUS_STYLES[d.status] ?? STATUS_STYLES.idle;
              const isOpen = expandedRun === d.id;
              return (
                <div
                  key={d.id}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/40 transition hover:border-slate-300"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedRun(isOpen ? null : d.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left"
                  >
                    <div className="flex items-center gap-3">
                      {d.status === "succeeded" ? (
                        <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                      ) : d.status === "running" ? (
                        <Loader2 className="size-4 shrink-0 animate-spin text-amber-600" />
                      ) : (
                        <XCircle className="size-4 shrink-0 text-rose-600" />
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-900">{d.targetName}</span>
                          <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                            {d.environment}
                          </span>
                          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", st.badge)}>
                            {st.label}
                          </span>
                          {d.commitSha && (
                            <span className="font-mono text-[11px] text-slate-500">
                              {d.commitSha.slice(0, 7)}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400">
                            via {d.triggeredBy} by {d.actor}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">{d.summary || d.commitMessage}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-500">
                      {d.durationMs !== null && (
                        <span>{Math.max(1, Math.round(d.durationMs / 1000))}s</span>
                      )}
                      <span>{formatDateTime(d.createdAt)}</span>
                      {isOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-slate-200/80 bg-slate-950 px-4 py-3 font-mono text-xs leading-relaxed text-slate-200">
                      <pre className="overflow-x-auto whitespace-pre-wrap">{d.logs || "No output logs."}</pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
