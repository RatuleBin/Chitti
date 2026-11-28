"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Bot, Loader2, Lock } from "lucide-react";
import { btn, inputCls } from "./ui";
import { cn } from "@/lib/utils";

export default function LoginForm({ next, enabled }: { next: string; enabled: boolean }) {
  const [password, setPassword] = useState("");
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
    <div className="w-full max-w-sm rounded-3xl bg-white p-8 shadow-2xl">
      <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-linear-to-br from-emerald-400 to-teal-600 text-white shadow-lg shadow-emerald-500/30">
        <Bot className="size-7" />
      </div>
      <h1 className="mt-5 text-center text-xl font-semibold text-slate-900">Chitti Admin</h1>
      <p className="mt-1 text-center text-sm text-slate-500">Sign in to manage your AI support agent</p>
      {enabled ? (
        <form onSubmit={submit} className="mt-6 space-y-3">
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Admin password"
              className={cn(inputCls, "pl-9")}
            />
          </div>
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <button disabled={loading || !password} className={cn(btn.primary, "w-full py-2.5")}>
            {loading && <Loader2 className="animate-spin" />} Sign in
          </button>
        </form>
      ) : (
        <div className="mt-6 space-y-3 text-center">
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            No ADMIN_PASSWORD is set, so the dashboard is open.
          </p>
          <Link href="/" className={cn(btn.primary, "w-full")}>
            Go to dashboard
          </Link>
        </div>
      )}
    </div>
  );
}
