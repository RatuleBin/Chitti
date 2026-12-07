"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { btn, inputCls } from "./ui";
import { cn } from "@/lib/utils";

export default function LoginForm({
  next,
  enabled,
  companyName,
  expired = false,
}: {
  next: string;
  enabled: boolean;
  companyName?: string;
  expired?: boolean;
}) {
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const target = next.startsWith("/") && !next.startsWith("//") ? next : "/";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        window.location.href = target;
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error || "That password did not work.");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    }
    setLoading(false);
  }

  return (
    <div className="w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_18px_50px_-24px_rgba(15,23,42,0.25)] sm:p-7">
      <h2 className="text-[22px] font-semibold tracking-tight text-slate-900">Welcome back</h2>
      <p className="mt-1 text-sm text-slate-500">
        {enabled ? `Sign in to ${companyName || "your workspace"}.` : "Password login is turned off for this workspace."}
      </p>

      {expired ? (
        <p className="mt-4 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-800">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          Your session ended, so Chitti signed you out. Sign in again and you will land back where you were.
        </p>
      ) : null}

      {enabled ? (
        <form onSubmit={submit} className="mt-6 space-y-3.5">
          <div>
            <label htmlFor="password" className="mb-1 block text-xs font-medium text-slate-700">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                id="password"
                name="password"
                type={showPw ? "text" : "password"}
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your dashboard password"
                aria-invalid={Boolean(error)}
                className={cn(inputCls, "h-10 pr-10 pl-10")}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-2.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                aria-label={showPw ? "Hide password" : "Show password"}
              >
                {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p className="flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700" role="alert">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              {error}
            </p>
          )}

          <button disabled={loading || !password.trim()} className={cn(btn.primary, "h-10 w-full")}>
            {loading ? <Loader2 className="animate-spin" /> : <ArrowRight />}
            {loading ? "Signing in…" : "Sign in"}
          </button>
          <p className="text-center text-[11px] text-slate-400">Press Enter to continue</p>
        </form>
      ) : (
        <div className="mt-6 space-y-3 text-center">
          <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            Anyone with this address can open the dashboard.
          </p>
          <Link href="/" className={cn(btn.primary, "h-10 w-full")}>
            Open dashboard
          </Link>
        </div>
      )}
    </div>
  );
}
