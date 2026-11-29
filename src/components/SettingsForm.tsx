"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  Brain,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Gauge,
  Inbox,
  KeyRound,
  Loader2,
  MessageCircle,
  Save,
  UserRound,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { Card, PageHeader, btn, inputCls } from "./ui";
import { INBOX_MODES, MANAGER_STYLES, MODEL_SUGGESTIONS } from "@/lib/constants";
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
  adminPassword: string;
};

type Integrations = {
  ai: { configured: boolean; provider: string };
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
  "Asia/Jakarta",
  "Asia/Tokyo",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Section({ id, icon: Icon, title, description, children }: { id?: string; icon: LucideIcon; title: string; description: string; children: ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-6 p-5 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
          <Icon className="size-4.5" />
        </div>
        <div>
          <h2 className="font-semibold text-slate-900">{title}</h2>
          <p className="text-sm text-slate-500">{description}</p>
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {hint && <span className="mt-0.5 block text-xs text-slate-400">{hint}</span>}
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 p-4">
      <div>
        <p className="text-sm font-medium text-slate-700">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-400">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition", checked ? "bg-emerald-500" : "bg-slate-300")}
      >
        <span className={cn("inline-block size-5 rounded-full bg-white shadow transition", checked ? "translate-x-5.5" : "translate-x-0.5")} />
      </button>
    </div>
  );
}

function StatusLine({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3 text-sm">
      <span className="font-medium text-slate-700">{label}</span>
      <span className={cn("inline-flex items-center gap-1.5 text-right text-xs font-medium", ok ? "text-emerald-600" : "text-amber-600")}>
        {ok ? <CheckCircle2 className="size-4 shrink-0" /> : <XCircle className="size-4 shrink-0" />}
        {detail}
      </span>
    </div>
  );
}

function CopyBlock({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  }
  return (
    <div className="relative">
      <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-xl bg-slate-950 p-4 pr-12 font-mono text-xs leading-relaxed text-emerald-200">{value}</pre>
      <button type="button" onClick={copy} className="absolute right-2 top-2 rounded-lg bg-white/10 p-2 text-white/80 transition hover:bg-white/20" aria-label="Copy">
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}

const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] text-slate-700">{children}</code>
);

export default function SettingsForm() {
  const [s, setS] = useState<SettingsT | null>(null);
  const [integrations, setIntegrations] = useState<Integrations | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [origin] = useState(() => (typeof window !== "undefined" ? window.location.origin : ""));
  const [browserTz] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {
      return "";
    }
  });

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { settings: SettingsT; integrations: Integrations }) => {
        setS(d.settings);
        setIntegrations(d.integrations);
      })
      .catch(() => setToast({ ok: false, text: "Couldn't load settings" }));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  function set<K extends keyof SettingsT>(key: K, value: SettingsT[K]) {
    setS((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
  }

  async function save() {
    if (!s) return;
    setSaving(true);
    try {
      const res = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setS(data.settings);
      setIntegrations(data.integrations);
      setDirty(false);
      setToast({ ok: true, text: "Saved — Chitti uses the new settings immediately." });
    } catch (err) {
      setToast({ ok: false, text: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setSaving(false);
    }
  }

  if (!s || !integrations) {
    return (
      <div className="grid place-items-center p-20 text-slate-400">
        <Loader2 className="size-6 animate-spin" />
      </div>
    );
  }

  const workdays = new Set(s.workdays.split(",").filter(Boolean).map(Number));
  const toggleDay = (d: number) => {
    const next = new Set(workdays);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    set("workdays", Array.from(next).sort().join(","));
  };
  const cronUrl = `${origin}/api/cron/tick${integrations.cronSecret ? "?secret=YOUR_CRON_SECRET" : ""}`;

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        eyebrow="Workspace Configuration"
        title="Settings"
        description="Tell Chitti who you are, how your team works, and how to manage your routine."
        actions={
          <button onClick={save} disabled={!dirty || saving} className={btn.primary}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save changes
          </button>
        }
      />

      {/* Sticky Quick Jump Tabs */}
      <div className="sticky top-2 z-20 flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200/90 bg-white/90 p-2 shadow-2xs backdrop-blur-md">
        {[
          { href: "#profile", label: "Identity" },
          { href: "#routine", label: "Daily routine" },
          { href: "#style", label: "Management style" },
          { href: "#inbox", label: "Outside inbox" },
          { href: "#ai", label: "AI brain" },
          { href: "#whatsapp", label: "WhatsApp" },
          { href: "#security", label: "Security" },
        ].map((tab) => (
          <a
            key={tab.href}
            href={tab.href}
            className="shrink-0 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          >
            {tab.label}
          </a>
        ))}
      </div>

      <Section id="profile" icon={UserRound} title="You & your assistant" description="Chitti reports to you and takes commands only from your number.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Your name">
            <input className={inputCls} value={s.ownerName} onChange={(e) => set("ownerName", e.target.value)} placeholder="e.g. Ratul" />
          </Field>
          <Field label="Your WhatsApp number" hint="Summaries & alerts go here; commands from this number are obeyed.">
            <input className={inputCls} value={s.ownerPhone} onChange={(e) => set("ownerPhone", e.target.value)} placeholder="8801712345678" inputMode="tel" />
          </Field>
          <Field label="Assistant name">
            <input className={inputCls} value={s.assistantName} onChange={(e) => set("assistantName", e.target.value)} />
          </Field>
          <Field label="Company / team name">
            <input className={inputCls} value={s.companyName} onChange={(e) => set("companyName", e.target.value)} />
          </Field>
        </div>
        <Field label="What Chitti should know" hint="Projects, priorities, deadlines, office rules — used to judge updates and answer questions.">
          <textarea
            rows={5}
            className={inputCls}
            value={s.context}
            onChange={(e) => set("context", e.target.value)}
            placeholder={"e.g. We're launching the mobile app on Dec 15 — top priority.\nOffice hours 10am–7pm. Leave requests need 1 day notice."}
          />
        </Field>
      </Section>

      <Section id="routine" icon={CalendarClock} title="Daily routine" description={`Chitti works on your local time. Right now it's ${integrations.now.time} on ${integrations.now.date} in ${s.timezone}.`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Timezone">
            <input list="tz-list" className={inputCls} value={s.timezone} onChange={(e) => set("timezone", e.target.value)} />
            <datalist id="tz-list">
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz} />
              ))}
            </datalist>
          </Field>
          <div>
            <span className="text-sm font-medium text-slate-700">Workdays</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {DAYS.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(i)}
                  className={cn(
                    "rounded-lg px-2.5 py-2 text-xs font-semibold transition",
                    workdays.has(i) ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200",
                  )}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </div>
        {browserTz && browserTz !== s.timezone && (
          <button type="button" onClick={() => set("timezone", browserTz)} className="text-xs font-medium text-emerald-700 hover:underline">
            Use my browser&apos;s timezone ({browserTz})
          </button>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Morning check-in">
            <input type="time" className={inputCls} value={s.checkinTime} onChange={(e) => set("checkinTime", e.target.value)} />
          </Field>
          <Field label="Reminder (if no update)">
            <input type="time" className={inputCls} value={s.reminderTime} onChange={(e) => set("reminderTime", e.target.value)} />
          </Field>
          <Field label="Daily summary to you">
            <input type="time" className={inputCls} value={s.summaryTime} onChange={(e) => set("summaryTime", e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Toggle checked={s.checkinEnabled} onChange={(v) => set("checkinEnabled", v)} label="Morning check-ins" hint="Ask every active member for their update on workdays." />
          <Toggle checked={s.reminderEnabled} onChange={(v) => set("reminderEnabled", v)} label="Follow-up reminders" hint="Nudge people who haven't replied yet." />
          <Toggle checked={s.summaryEnabled} onChange={(v) => set("summaryEnabled", v)} label="Daily summary" hint="A full work report on your WhatsApp." />
          <Toggle checked={s.summaryEveryday} onChange={(v) => set("summaryEveryday", v)} label="Summary on days off too" hint="Include weekends (tasks + inbox digest)." />
        </div>
        <Field label="Check-in message" hint={<>Placeholders: <Code>{"{name}"}</Code> <Code>{"{owner}"}</Code> <Code>{"{company}"}</Code>. Chitti adds their last plan and due tasks automatically.</>}>
          <textarea rows={4} className={inputCls} value={s.checkinMessage} onChange={(e) => set("checkinMessage", e.target.value)} />
        </Field>
      </Section>

      <Section id="style" icon={Gauge} title="Management style" description="How Chitti talks to your team and how hard it pushes.">
        <div className="grid gap-2 sm:grid-cols-3">
          {Object.entries(MANAGER_STYLES).map(([key, st]) => (
            <button
              key={key}
              type="button"
              onClick={() => set("managerStyle", key)}
              className={cn(
                "rounded-xl border p-3 text-left transition",
                s.managerStyle === key ? "border-emerald-500 bg-emerald-50" : "border-slate-200 hover:bg-slate-50",
              )}
            >
              <div className={cn("text-sm font-semibold", s.managerStyle === key ? "text-emerald-800" : "text-slate-700")}>{st.label}</div>
              <div className="mt-0.5 text-xs text-slate-500">{st.description}</div>
            </button>
          ))}
        </div>
        <Toggle
          checked={s.allowCoordination}
          onChange={(v) => set("allowCoordination", v)}
          label="Let Chitti coordinate between teammates"
          hint="E.g. when Rafi is blocked waiting on Karim, Chitti messages Karim directly to unblock him."
        />
      </Section>

      <Section id="inbox" icon={Inbox} title="People outside your team" description={s.whatsappMode === "personal" ? "How Chitti handles messages in your own WhatsApp from people outside the team." : "When clients, vendors or anyone else messages Chitti's number."}>
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(INBOX_MODES).map(([key, mode]) => (
            <button
              key={key}
              type="button"
              onClick={() => set("inboxMode", key)}
              className={cn("rounded-xl border p-3 text-left transition", s.inboxMode === key ? "border-emerald-500 bg-emerald-50" : "border-slate-200 hover:bg-slate-50")}
            >
              <div className={cn("text-sm font-semibold", s.inboxMode === key ? "text-emerald-800" : "text-slate-700")}>{mode.label}</div>
              <div className="mt-0.5 text-xs text-slate-500">{mode.description}</div>
            </button>
          ))}
        </div>
        <Toggle checked={s.alertUrgent} onChange={(v) => set("alertUrgent", v)} label="Alert me instantly about urgent messages" hint="Chitti forwards anything time-sensitive to your WhatsApp right away." />
      </Section>

      <Section id="ai" icon={Brain} title="AI brain" description="OpenRouter powers Chitti's understanding — same as the original Chitti workflow.">
        <StatusLine
          ok={integrations.ai.configured}
          label="AI provider"
          detail={integrations.ai.configured ? `${integrations.ai.provider} connected` : "Offline mode — set OPENROUTER_API_KEY for full intelligence"}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Model" hint="Any OpenRouter model id.">
            <input list="model-list" className={inputCls} value={s.model} onChange={(e) => set("model", e.target.value)} />
            <datalist id="model-list">
              {MODEL_SUGGESTIONS.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Field>
          <Field label={`Creativity: ${s.temperature.toFixed(2)}`} hint="0.2–0.4 keeps it consistent and factual.">
            <input type="range" min={0} max={1.2} step={0.05} value={s.temperature} onChange={(e) => set("temperature", Number(e.target.value))} className="mt-2 w-full accent-emerald-600" />
          </Field>
        </div>
      </Section>

      <Section id="whatsapp" icon={MessageCircle} title="WhatsApp" description="How Chitti is connected to WhatsApp.">
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            { key: "dedicated", title: "Option A · Chitti's own number", text: "Your team chats with Chitti; you command it from your personal number. Recommended." },
            { key: "personal", title: "Option B · Your own number", text: "Chitti reads your chats and you give commands in your “Message yourself” chat." },
          ].map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => set("whatsappMode", o.key)}
              className={cn("rounded-xl border p-3 text-left transition", s.whatsappMode === o.key ? "border-emerald-500 bg-emerald-50" : "border-slate-200 hover:bg-slate-50")}
            >
              <div className={cn("text-sm font-semibold", s.whatsappMode === o.key ? "text-emerald-800" : "text-slate-700")}>{o.title}</div>
              <div className="mt-0.5 text-xs text-slate-500">{o.text}</div>
            </button>
          ))}
        </div>
        <StatusLine
          ok={integrations.evolution.configured && integrations.whatsapp.state === "open"}
          label="Chitti's WhatsApp"
          detail={
            !integrations.evolution.configured
              ? "Evolution API not configured"
              : integrations.whatsapp.state === "open"
                ? `Linked as +${integrations.whatsapp.number}${integrations.whatsapp.profileName ? ` (${integrations.whatsapp.profileName})` : ""}`
                : "Not linked"
          }
        />
        <Toggle
          checked={s.autoIntroduce}
          onChange={(v) => set("autoIntroduce", v)}
          label="Introduce new team members automatically"
          hint="Chitti sends a short intro from its number as soon as you add someone."
        />
        <a href="/connect" className={cn(btn.secondary, "w-fit")}>
          <MessageCircle /> Open WhatsApp setup (QR code, webhook, team intros)
        </a>
      </Section>

      <Section id="security" icon={KeyRound} title="Security & reliability" description="Protect the dashboard with your login password and keep Chitti running 24/7.">
        <StatusLine
          ok={integrations.adminPassword}
          label="Dashboard login"
          detail={integrations.adminPassword ? "Password protection enabled" : "Open — enter a password below to require login"}
        />
        <Field label="Dashboard login password" hint="Required at /login across devices. Enter 'off' only if you want to disable password login.">
          <input
            type="text"
            className={inputCls}
            value={s.adminPassword ?? ""}
            onChange={(e) => set("adminPassword", e.target.value)}
            placeholder="64325319"
          />
        </Field>
        <div>
          <p className="text-sm font-medium text-slate-700">Backup cron URL (optional)</p>
          <p className="mb-1.5 text-xs text-slate-400">
            The built-in scheduler checks every minute while the server runs. On serverless hosting, ping this URL every few minutes from any cron service.
          </p>
          <CopyBlock value={cronUrl} />
        </div>
      </Section>

      {dirty && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 lg:pl-64">
          <div className="flex animate-fade-in items-center gap-3 rounded-2xl bg-slate-900 py-2 pl-5 pr-2 text-sm text-white shadow-2xl">
            You have unsaved changes
            <button onClick={save} disabled={saving} className={btn.primary}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} Save
            </button>
          </div>
        </div>
      )}
      {toast && (
        <div className={cn("fixed right-4 top-4 z-50 animate-fade-in rounded-xl px-4 py-2.5 text-sm font-medium text-white shadow-lg", toast.ok ? "bg-emerald-600" : "bg-rose-600")}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
