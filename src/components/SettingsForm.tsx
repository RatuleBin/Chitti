"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  Brain,
  CalendarClock,
  CheckCircle2,
  KeyRound,
  Loader2,
  MessageCircle,
  Plug,
  Save,
  UserRound,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { Card, PageHeader, btn, inputCls } from "./ui";
import { MODEL_SUGGESTIONS } from "@/lib/constants";
import { cn } from "@/lib/utils";

type SettingsT = {
  assistantName: string;
  ownerName: string;
  ownerPhone: string;
  companyName: string;
  context: string;
  timezone: string;
  workdays: string;
  checkinTime: string;
  reminderTime: string;
  summaryTime: string;
  checkinEnabled: boolean;
  reminderEnabled: boolean;
  summaryEnabled: boolean;
  summaryEveryday: boolean;
  checkinMessage: string;
  managerStyle: string;
  allowCoordination: boolean;
  inboxMode: string;
  alertUrgent: boolean;
  model: string;
  temperature: number;
  whatsappMode: string;
  autoIntroduce: boolean;
  aiApiKey: string;
  evolutionUrl: string;
  evolutionApiKey: string;
  evolutionInstance: string;
  adminPassword: string;
};

type Integrations = {
  ai: { configured: boolean; provider: string; keySource?: string; maskedKey?: string; baseUrl?: string };
  evolution: { configured: boolean; url: string; instance: string };
  whatsapp: { state: string; number: string; profileName: string };
  webhookSecret: boolean;
  cronSecret: boolean;
  adminPassword: boolean;
  now: { date: string; time: string };
};

const TIMEZONES = [
  "Asia/Dhaka",
  "Asia/Kolkata",
  "Asia/Karachi",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Asia/Singapore",
  "Asia/Kuala_Lumpur",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
];

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Section({
  id,
  icon: Icon,
  title,
  description,
  children,
}: {
  id?: string;
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card id={id} className="scroll-mt-6 p-5 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
          <Icon className="size-4.5" />
        </div>
        <div>
          <h2 className="font-semibold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500">{description}</p>
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-slate-700">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-200/80 px-4 py-3 hover:bg-slate-50/60">
      <div>
        <div className="text-sm font-medium text-slate-800">{label}</div>
        {hint && <div className="text-xs text-slate-500">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-emerald-600" : "bg-slate-200",
        )}
      >
        <span
          className={cn(
            "inline-block size-4 transform rounded-full bg-white shadow-xs transition-transform",
            checked ? "translate-x-6" : "translate-x-1",
          )}
        />
      </button>
    </label>
  );
}

function StatusRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-2.5 text-sm">
      <span className="flex items-center gap-2 font-medium text-slate-800">
        {ok ? <CheckCircle2 className="size-4 text-emerald-600" /> : <XCircle className="size-4 text-amber-500" />}
        {label}
      </span>
      <span className="text-xs text-slate-500">{detail}</span>
    </div>
  );
}

export default function SettingsForm() {
  const [s, setS] = useState<SettingsT | null>(null);
  const [integrations, setIntegrations] = useState<Integrations | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [aiTest, setAiTest] = useState<{ ok: boolean; text: string; meta?: string } | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { settings: SettingsT; integrations: Integrations };
      setS(data.settings);
      setIntegrations(data.integrations);
    })();
  }, []);

  function set<K extends keyof SettingsT>(key: K, val: SettingsT[K]) {
    setS((prev) => (prev ? { ...prev, [key]: val } : prev));
    setDirty(true);
  }

  function toggleDay(day: number) {
    if (!s) return;
    const setDays = new Set(
      s.workdays
        .split(",")
        .map((x) => Number(x.trim()))
        .filter((n) => !Number.isNaN(n)),
    );
    if (setDays.has(day)) setDays.delete(day);
    else setDays.add(day);
    set(
      "workdays",
      Array.from(setDays)
        .sort()
        .join(","),
    );
  }

  async function testAi() {
    setTesting(true);
    setAiTest(null);
    try {
      const res = await fetch("/api/ai/test", { method: "POST" });
      const data = (await res.json()) as {
        ok: boolean;
        model?: string;
        latencyMs?: number;
        error?: string;
        hint?: string;
        keySource?: string;
        maskedKey?: string;
        baseUrl?: string;
        keyFormatOk?: boolean;
        keyProbe?: { ok: boolean; label?: string; error?: string };
      };
      const meta = [
        data.keySource ? `key ${data.maskedKey || "saved"} (${data.keySource === "dashboard" ? "from this page" : data.keySource})` : null,
        data.keyFormatOk === false ? "key format looks wrong" : null,
        data.keyProbe && !data.keyProbe.ok ? `key check failed: ${data.keyProbe.error ?? "unknown"}` : null,
        data.baseUrl ? data.baseUrl : null,
      ]
        .filter(Boolean)
        .join(" · ");
      setAiTest(
        data.ok
          ? { ok: true, text: `Working — ${data.model} replied in ${data.latencyMs ?? 0} ms`, meta }
          : { ok: false, text: [data.error, data.hint].filter(Boolean).join(" · "), meta },
      );
    } catch (err) {
      setAiTest({ ok: false, text: err instanceof Error ? err.message : "Test failed" });
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    if (!s) return;
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(s),
      });
      const data = (await res.json()) as { settings?: SettingsT; integrations?: Integrations; error?: string };
      if (!res.ok) throw new Error(data.error || "Save failed");
      if (data.settings) setS(data.settings);
      if (data.integrations) setIntegrations(data.integrations);
      setDirty(false);
      setToast({ ok: true, text: "Settings saved" });
    } catch (err) {
      setToast({ ok: false, text: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setSaving(false);
      setTimeout(() => setToast(null), 3500);
    }
  }

  if (!s || !integrations) {
    return (
      <div className="flex justify-center py-16 text-slate-400">
        <Loader2 className="size-6 animate-spin" />
      </div>
    );
  }

  const activeDays = new Set(
    s.workdays
      .split(",")
      .map((x) => Number(x.trim()))
      .filter((n) => !Number.isNaN(n)),
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-20">
      <PageHeader
        title="Settings"
        description="Simple configuration for your agency, schedule, AI model, and login password"
        actions={
          <button onClick={save} disabled={!dirty || saving} className={btn.primary}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save Changes
          </button>
        }
      />

      {/* 1. Profile & Company */}
      <Section icon={UserRound} title="Profile & Agency" description="Your name, WhatsApp number, and company details.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Assistant Name">
            <input value={s.assistantName} onChange={(e) => set("assistantName", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Company Name">
            <input value={s.companyName} onChange={(e) => set("companyName", e.target.value)} className={inputCls} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Your Name">
            <input value={s.ownerName} onChange={(e) => set("ownerName", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Your WhatsApp Number" hint="Where Chitti sends your daily summary">
            <input
              value={s.ownerPhone}
              onChange={(e) => set("ownerPhone", e.target.value)}
              placeholder="+8801..."
              className={inputCls}
            />
          </Field>
        </div>

        <Field label="About Your Company (optional)" hint="Short context so Chitti knows what your agency does">
          <textarea
            rows={3}
            value={s.context}
            onChange={(e) => set("context", e.target.value)}
            className={inputCls}
          />
        </Field>
      </Section>

      {/* 2. Daily Schedule */}
      <Section icon={CalendarClock} title="Daily Schedule" description="When Chitti checks in with your team and sends your summary.">
        <Field label="Timezone">
          <select value={s.timezone} onChange={(e) => set("timezone", e.target.value)} className={inputCls}>
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Working Days">
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d, i) => {
              const on = activeDays.has(i);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(i)}
                  className={cn(
                    "rounded-xl px-3.5 py-2 text-xs font-medium transition",
                    on ? "bg-emerald-600 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </Field>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Morning Check-in">
            <input type="time" value={s.checkinTime} onChange={(e) => set("checkinTime", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Reminder Time">
            <input type="time" value={s.reminderTime} onChange={(e) => set("reminderTime", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Daily Summary">
            <input type="time" value={s.summaryTime} onChange={(e) => set("summaryTime", e.target.value)} className={inputCls} />
          </Field>
        </div>

        <div className="space-y-2.5 pt-1">
          <Toggle
            checked={s.checkinEnabled}
            onChange={(v) => set("checkinEnabled", v)}
            label="Automatic morning check-in"
            hint="Off by default — Chitti will only message WhatsApp teammates when you ask"
          />
          <Toggle
            checked={s.reminderEnabled}
            onChange={(v) => set("reminderEnabled", v)}
            label="Automatic reminder"
            hint="Off by default — prevents automatic follow-up pings on WhatsApp"
          />
          <Toggle
            checked={s.autoIntroduce}
            onChange={(v) => set("autoIntroduce", v)}
            label="Auto-welcome new WhatsApp members"
            hint="Off by default — no automatic welcome message when adding a human member"
          />
          <Toggle
            checked={s.summaryEnabled}
            onChange={(v) => set("summaryEnabled", v)}
            label="Send daily summary to me"
            hint="Receive one clean WhatsApp report at the end of the day"
          />
        </div>
      </Section>

      {/* 3. AI & WhatsApp */}
      <Section id="ai" icon={Brain} title="AI & WhatsApp" description="Paste your API keys right here — no server terminal needed.">
        <div className="space-y-2">
          <StatusRow
            ok={integrations.ai.configured}
            label="AI Connection"
            detail={
              integrations.ai.configured
                ? `${integrations.ai.provider} · key ${integrations.ai.maskedKey ?? "saved"}${
                    integrations.ai.keySource === "dashboard" ? " from this page" : ` from ${integrations.ai.keySource}`
                  }`
                : "Paste your OpenRouter API key below"
            }
          />
          <StatusRow
            ok={integrations.whatsapp.state === "open"}
            label="WhatsApp Status"
            detail={
              integrations.whatsapp.state === "open"
                ? `Connected (+${integrations.whatsapp.number || "linked"})`
                : integrations.evolution.configured
                  ? "Server ready — scan QR code to link"
                  : "Enter Evolution API URL & key below (optional)"
            }
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="OpenRouter API Key" hint="Powers Chitti & your 12 AI teammates">
            <div className="space-y-2">
              <input
                type="password"
                value={s.aiApiKey ?? ""}
                onChange={(e) => set("aiApiKey", e.target.value)}
                placeholder="sk-or-v1-..."
                className={inputCls}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void testAi()} disabled={testing} className={btn.secondary}>
                  {testing ? <Loader2 className="animate-spin" /> : <Plug />} Test AI connection
                </button>
                {dirty && <span className="text-xs text-slate-400">Save first, then test</span>}
              </div>
              {aiTest && (
                <div
                  className={cn(
                    "space-y-1 rounded-lg px-3 py-2 text-xs",
                    aiTest.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700",
                  )}
                >
                  <p className="font-medium">{aiTest.text}</p>
                  {aiTest.meta && <p className="break-words text-[11px] opacity-75">{aiTest.meta}</p>}
                </div>
              )}
            </div>
          </Field>

          <Field label="AI Model">
            <select value={s.model} onChange={(e) => set("model", e.target.value)} className={inputCls}>
              {MODEL_SUGGESTIONS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Evolution API URL (optional)" hint="For live WhatsApp QR">
            <input
              value={s.evolutionUrl ?? ""}
              onChange={(e) => set("evolutionUrl", e.target.value)}
              placeholder="https://evo.yourdomain.com"
              className={inputCls}
            />
          </Field>
          <Field label="Evolution API Key (optional)">
            <input
              type="password"
              value={s.evolutionApiKey ?? ""}
              onChange={(e) => set("evolutionApiKey", e.target.value)}
              placeholder="Global API key"
              className={inputCls}
            />
          </Field>
          <Field label="Instance Name">
            <input
              value={s.evolutionInstance ?? "chitti"}
              onChange={(e) => set("evolutionInstance", e.target.value)}
              placeholder="chitti"
              className={inputCls}
            />
          </Field>
        </div>

        <Link href="/connect" className={cn(btn.secondary, "w-fit")}>
          <MessageCircle /> Open WhatsApp QR Setup
        </Link>
      </Section>

      {/* 4. Login Password */}
      <Section id="security" icon={KeyRound} title="Login Password" description="Protect your dashboard with a simple password.">
        <Field label="Dashboard Password" hint="Default is 64325319. Type 'off' if you want to turn password login off.">
          <input
            type="text"
            className={inputCls}
            value={s.adminPassword ?? ""}
            onChange={(e) => set("adminPassword", e.target.value)}
            placeholder="64325319"
          />
        </Field>
      </Section>

      {dirty && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 lg:pl-60">
          <div className="flex animate-fade-in items-center gap-3 rounded-2xl bg-slate-900 py-2 pl-5 pr-2 text-sm text-white shadow-xl">
            Unsaved changes
            <button onClick={save} disabled={saving} className={btn.primary}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} Save
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={cn(
            "fixed right-4 top-4 z-50 animate-fade-in rounded-xl px-4 py-2.5 text-sm font-medium text-white shadow-lg",
            toast.ok ? "bg-emerald-600" : "bg-rose-600",
          )}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
