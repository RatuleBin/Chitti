"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Bot, Crown, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { btn, inputCls } from "./ui";
import { cn } from "@/lib/utils";

export default function LoginForm({
  next,
  enabled,
  companyName,
}: {
  next: string;
  enabled: boolean;
  companyName?: string;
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
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (res.ok) {
      window.location.href = target;
      return;
    }
    const data = await res.json().catch(() => ({}));
    setError(data.error || "Login failed");
    setLoading(false);
  }

  return (
    <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-white p-8 shadow-2xl">
      <div className="relative mx-auto grid size-15 place-items-center rounded-2xl bg-linear-to-br from-emerald-400 via-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/30">
        <Bot className="size-7.5" />
        <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-amber-400 text-slate-950 ring-2 ring-white">
          <Crown className="size-3" />
        </span>
      </div>
      <h1 className="mt-5 text-center text-xl font-semibold tracking-tight text-slate-900">Chitti · Agency Founder</h1>
      <p className="mt-1 text-center text-sm text-slate-500">
        Sign in to {companyName || "RansTech Digital"} command center
      </p>
      {enabled ? (
        <form onSubmit={submit} className="mt-6 space-y-3.5">
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type={showPw ? "text" : "password"}
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter login password"
              className={cn(inputCls, "pr-10 pl-10")}
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              aria-label={showPw ? "Hide password" : "Show password"}
            >
              {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}
          <button disabled={loading || !password.trim()} className={cn(btn.primary, "w-full py-2.5")}>
            {loading && <Loader2 className="animate-spin" />} Sign in
          </button>
        </form>
      ) : (
        <div className="mt-6 space-y-3 text-center">
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            Login password protection is currently turned off.
          </p>
          <Link href="/" className={cn(btn.primary, "w-full")}>
            Go to dashboard
          </Link>
        </div>
      )}
    </div>
  );
}
