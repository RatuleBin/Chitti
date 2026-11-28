"use client";

import { useEffect, useState } from "react";
import {
  BrainCircuit,
  Calendar,
  CheckCircle2,
  CreditCard,
  Loader2,
  Mail,
  PackageCheck,
  RefreshCw,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { cn, timeAgo } from "@/lib/utils";
import type { GmailProduct } from "@/db/schema";

const SAMPLE_EMAILS = `Subject: Your receipt from Vercel Inc #INV2049
From: billing@vercel.com
Thank you for your payment of $20.00 USD for Vercel Pro Plan (monthly subscription). Your next billing renews on December 28, 2026.

---

Subject: Invoice for OpenRouter API Credits
From: support@openrouter.ai
Order ID: OR98412. Payment of $50.00 USD confirmed for AI model usage on Chitti Super Brain.

---

Subject: Cloudflare Domain Renewal Confirmation
From: noreply@cloudflare.com
Your annual domain registration for chittiapp.com ($10.44 per year) is active and renews on November 15, 2027.`;

const CATEGORY_STYLES: Record<string, string> = {
  software: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
  cloud: "bg-sky-50 text-sky-700 ring-sky-600/20",
  domain: "bg-violet-50 text-violet-700 ring-violet-600/20",
  ecommerce: "bg-amber-50 text-amber-800 ring-amber-600/20",
  hardware: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  service: "bg-slate-100 text-slate-700 ring-slate-300",
};

export default function SuperBrainHub({ assistantName }: { assistantName: string }) {
  const [products, setProducts] = useState<GmailProduct[]>([]);
  const [productsSummary, setProductsSummary] = useState("");
  const [memoriesCount, setMemoriesCount] = useState(0);
  const [meetingsCount, setMeetingsCount] = useState(0);

  // Gmail config
  const [gmailEmail, setGmailEmail] = useState("");
  const [gmailAppPassword, setGmailAppPassword] = useState("");
  const [hasSavedPass, setHasSavedPass] = useState(false);
  const [gmailAutoSync, setGmailAutoSync] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  // Brain config
  const [superBrainMode, setSuperBrainMode] = useState(true);
  const [modelName, setModelName] = useState("");
  const [aiConfigured, setAiConfigured] = useState(false);

  // Paste / ingest
  const [rawEmailText, setRawEmailText] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [syncingImap, setSyncingImap] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/gmail", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          products: GmailProduct[];
          productsSummary: string;
          memoriesCount: number;
          meetingsCount: number;
          gmail: { email: string; hasAppPassword: boolean; autoSync: boolean; lastSyncedAt: string | null };
          brain: { superBrainMode: boolean; model: string; aiConfigured: boolean };
        };
        if (!alive) return;
        setProducts(data.products ?? []);
        setProductsSummary(data.productsSummary ?? "");
        setMemoriesCount(data.memoriesCount ?? 0);
        setMeetingsCount(data.meetingsCount ?? 0);
        setGmailEmail(data.gmail.email ?? "");
        setHasSavedPass(data.gmail.hasAppPassword);
        if (data.gmail.hasAppPassword) setGmailAppPassword("••••••••");
        setGmailAutoSync(data.gmail.autoSync);
        setLastSyncedAt(data.gmail.lastSyncedAt);
        setSuperBrainMode(data.brain.superBrainMode);
        setModelName(data.brain.model);
        setAiConfigured(data.brain.aiConfigured);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function handleSaveGmailConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingConfig(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_config",
          gmailEmail,
          gmailAppPassword,
          gmailAutoSync,
          superBrainMode,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        gmail?: { hasAppPassword: boolean };
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not save Gmail settings.");
      } else {
        setHasSavedPass(Boolean(data.gmail?.hasAppPassword));
        setNotice("Saved Super Brain and Gmail collector settings.");
      }
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleSyncImap() {
    setSyncingImap(true);
    setError(null);
    setNotice(null);
    try {
      // Save credentials first if typed
      if (gmailEmail.trim()) {
        await fetch("/api/gmail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save_config",
            gmailEmail,
            gmailAppPassword,
            gmailAutoSync,
            superBrainMode,
          }),
        });
      }
      const res = await fetch("/api/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_imap" }),
      });
      const data = (await res.json()) as {
        scanned?: number;
        addedCount?: number;
        skippedCount?: number;
        products?: GmailProduct[];
        productsSummary?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not sync Gmail inbox.");
      } else {
        setProducts(data.products ?? []);
        if (data.productsSummary) setProductsSummary(data.productsSummary);
        setLastSyncedAt(new Date().toISOString());
        setNotice(
          `Scanned ${data.scanned ?? 0} Gmail product and receipt emails and collected ${
            data.addedCount ?? 0
          } new items into ${assistantName}'s Super Brain.`,
        );
      }
    } finally {
      setSyncingImap(false);
    }
  }

  async function handleIngestText(e: React.FormEvent) {
    e.preventDefault();
    if (!rawEmailText.trim() || ingesting) return;
    setIngesting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ingest", rawText: rawEmailText.trim() }),
      });
      const data = (await res.json()) as {
        added?: GmailProduct[];
        products?: GmailProduct[];
        productsSummary?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not extract products from text.");
      } else {
        setProducts(data.products ?? []);
        if (data.productsSummary) setProductsSummary(data.productsSummary);
        setRawEmailText("");
        setNotice(
          `Extracted ${(data.added ?? []).length} product${
            (data.added ?? []).length === 1 ? "" : "s"
          } and added them to ${assistantName}'s Super Brain memory.`,
        );
      }
    } finally {
      setIngesting(false);
    }
  }

  async function toggleSuperBrain() {
    const next = !superBrainMode;
    setSuperBrainMode(next);
    await fetch("/api/gmail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save_config", superBrainMode: next }),
    });
  }

  async function deleteProduct(id: number) {
    const res = await fetch(`/api/gmail?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      setProducts((prev) => prev.filter((p) => p.id !== id));
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-16 text-sm text-slate-500">
        <Loader2 className="mr-2 size-4 animate-spin text-emerald-600" />
        Loading {assistantName} Super Brain and Gmail product memory...
      </div>
    );
  }

  const recurringCount = products.filter(
    (p) => p.billingCycle === "monthly" || p.billingCycle === "yearly",
  ).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {assistantName} Super Brain &amp; Gmail Product Collector
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-600/20">
              <Zap className="size-3" />
              {superBrainMode ? "Super Brain Active" : "Standard Mode"}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Collect subscriptions, SaaS tools, domains, invoices, and orders straight from Gmail so {assistantName} understands your full product stack alongside your team, tasks, and deployments.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleSuperBrain}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-xs transition",
            superBrainMode
              ? "bg-slate-900 text-white hover:bg-slate-800"
              : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
          )}
        >
          <BrainCircuit className="size-4 text-emerald-400" />
          {superBrainMode ? "Holistic Reasoning: ON" : "Enable Super Brain"}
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

      {/* Top Brain Intelligence Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium tracking-wide text-slate-500 uppercase">
            <span>Collected Products</span>
            <PackageCheck className="size-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">{products.length}</p>
          <p className="mt-1 text-xs text-slate-500">{recurringCount} recurring subscriptions</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium tracking-wide text-slate-500 uppercase">
            <span>Standing Rules</span>
            <BrainCircuit className="size-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">{memoriesCount}</p>
          <p className="mt-1 text-xs text-slate-500">Persistent SOP &amp; product rules</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium tracking-wide text-slate-500 uppercase">
            <span>Meeting Memory</span>
            <Calendar className="size-4 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">{meetingsCount}</p>
          <p className="mt-1 text-xs text-slate-500">Parsed recaps &amp; decisions</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium tracking-wide text-slate-500 uppercase">
            <span>Reasoning Engine</span>
            <Sparkles className="size-4 text-sky-600" />
          </div>
          <p className="mt-2 truncate text-base font-bold text-slate-900">
            {aiConfigured ? modelName : "Smart Local Engine"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {aiConfigured ? "Multi model auto fallback enabled" : "Add OpenRouter key for LLM"}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: Live Gmail IMAP Sync + Paste Email Extractor */}
        <div className="space-y-6 lg:col-span-5">
          {/* Direct Gmail IMAP Sync */}
          <form
            onSubmit={handleSaveGmailConfig}
            className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                  <Mail className="size-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Live Gmail Product Sync</h2>
                  <p className="text-xs text-slate-500">
                    Scans receipts, orders, invoices &amp; subscriptions via Gmail IMAP
                  </p>
                </div>
              </div>
              {lastSyncedAt && (
                <span className="text-[11px] text-slate-400">Synced {timeAgo(lastSyncedAt)}</span>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Your Gmail address</label>
              <input
                type="email"
                value={gmailEmail}
                onChange={(e) => setGmailEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Gmail 16 character App Password
              </label>
              <input
                type="password"
                value={gmailAppPassword}
                onChange={(e) => setGmailAppPassword(e.target.value)}
                placeholder={hasSavedPass ? "••••••••" : "xxxx xxxx xxxx xxxx"}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Create one in Google Account &rarr; Security &rarr; App Passwords. Or connect the Gmail app in chat.
              </p>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={gmailAutoSync}
                onChange={(e) => setGmailAutoSync(e.target.checked)}
                className="size-4 rounded border-slate-300 text-emerald-600"
              />
              <span>Automatically check Gmail every hour for new products &amp; renewals</span>
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={syncingImap || !gmailEmail.trim()}
                onClick={handleSyncImap}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
              >
                {syncingImap ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                {syncingImap ? "Scanning Gmail..." : "Collect Gmail Products Now"}
              </button>
              <button
                type="submit"
                disabled={savingConfig}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {savingConfig ? "Saving..." : "Save"}
              </button>
            </div>
          </form>

          {/* Instant Email / Receipt Paste Collector */}
          <form
            onSubmit={handleIngestText}
            className="space-y-3.5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Instant Email or Receipt Extractor
                </h2>
                <p className="text-xs text-slate-500">
                  Paste any Gmail receipt, invoice, or order text to train {assistantName} immediately
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRawEmailText(SAMPLE_EMAILS)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
              >
                <Sparkles className="size-3 text-emerald-600" />
                Load sample emails
              </button>
            </div>

            <textarea
              rows={6}
              value={rawEmailText}
              onChange={(e) => setRawEmailText(e.target.value)}
              placeholder="Paste one or more emails (separated by blank lines)..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
            />

            <button
              type="submit"
              disabled={ingesting || !rawEmailText.trim()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {ingesting ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              {ingesting ? "Extracting into Super Brain..." : "Extract Products into Super Brain"}
            </button>
          </form>
        </div>

        {/* Right column: Collected Products & Subscriptions Knowledge Base */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200/80 bg-slate-900 p-5 text-white shadow-xs">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-emerald-400 uppercase">
              <BrainCircuit className="size-4" />
              {assistantName}&apos;s Live Product &amp; Stack Awareness
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-200">{productsSummary}</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Collected Gmail Products, Subscriptions &amp; Orders
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Automatically referenced whenever you ask {assistantName} about tools, costs, renewals, or stack decisions.
                </p>
              </div>
            </div>

            {products.length === 0 ? (
              <div className="mt-6 rounded-xl border border-dashed border-slate-200 p-10 text-center">
                <CreditCard className="mx-auto size-8 text-slate-300" />
                <h3 className="mt-3 text-sm font-semibold text-slate-800">No Gmail products collected yet</h3>
                <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                  Connect your Gmail above, click <b>Load sample emails</b> on the left to test extraction right away, or tell {assistantName} in chat{" "}
                  <span className="font-medium text-slate-700">collect product: Vercel Pro $20 monthly</span>.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {products.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 transition hover:border-slate-300"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{p.name}</span>
                        <span className="text-xs font-medium text-slate-500">by {p.vendor}</span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ring-1 ring-inset",
                            CATEGORY_STYLES[p.category] ?? CATEGORY_STYLES.service,
                          )}
                        >
                          {p.category}
                        </span>
                        {p.price && (
                          <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-slate-900 ring-1 ring-slate-200">
                            {p.price}
                            {p.billingCycle === "monthly"
                              ? " / mo"
                              : p.billingCycle === "yearly"
                                ? " / yr"
                                : ""}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                          <CheckCircle2 className="size-3" />
                          {p.status.replace("_", " ")}
                        </span>
                      </div>

                      <p className="text-xs leading-relaxed text-slate-600">{p.summary}</p>

                      <div className="flex flex-wrap gap-3 pt-0.5 text-[11px] text-slate-400">
                        {p.renewalDate && <span>Renews: {p.renewalDate}</span>}
                        {p.orderRef && <span>Ref: {p.orderRef}</span>}
                        {p.sourceFrom && <span>From: {p.sourceFrom}</span>}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => deleteProduct(p.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Remove from Super Brain"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
