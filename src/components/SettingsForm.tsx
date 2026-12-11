"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  Eraser,
  HardDrive,
  KeyRound,
  Loader2,
  MessageCircle,
  Save,
  Trash2,
  UserRound,
  Rocket,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { Card, PageHeader, btn, inputCls } from "./ui";
import { toast } from "./Toast";
import { cn } from "@/lib/utils";
import { formatDayClock } from "@/lib/time";

type VersionInfo = {
  repo: string;
  running: { commit: string; builtAt: string };
  latest: { sha: string; shortSha: string; message: string; date: string } | null;
  upToDate: boolean | null;
  compareUrl: string | null;
  commitUrl: string;
};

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
  autoProgress: boolean;
  checkinEveryday: boolean;
  reminderEnabled: boolean;
  summaryEnabled: boolean;
  summaryEveryday: boolean;
  checkinMessage: string;
  managerStyle: string;
  allowCoordination: boolean;
  inboxMode: string;
  alertUrgent: boolean;
  whatsappMode: string;
  memberAutoReply: boolean;
  chatNotifyTeam: boolean;
  autoIntroduce: boolean;
  evolutionUrl: string;
  evolutionApiKey: string;
  evolutionInstance: string;
  adminPassword: string;
  cacheAutoClean: boolean;
  cacheKeepDays: number;
  cacheAutoIntervalSec: number;
};

type BackupFile = { name: string; bytes: number; createdAt: string };
type BackupState = {
  dir: string;
  retention: number;
  files: BackupFile[];
  totalBytes: number;
  latestAt: string | null;
};

type CacheStats = {
  recordings: { files: number; bytes: number };
  junk: { files: number; bytes: number; readyFiles: number; readyBytes: number };
  deployLogs: { runs: number; bytes: number; trimmableBytes: number };
  jobRuns: number;
  databaseBytes: number | null;
  autoClean: boolean;
  keepDays: number;
  autoIntervalSec: number;
  lastRunAt: string | null;
  lastReport: string;
};

/** How often the automatic cleaner runs. Keep in sync with the server's minimum (5 s). */
const CLEAN_EVERY: Array<[number, string]> = [
  [5, "Every 5 seconds"],
  [15, "Every 15 seconds"],
  [30, "Every 30 seconds"],
  [60, "Every minute"],
  [300, "Every 5 minutes"],
  [1800, "Every 30 minutes"],
];

function ago(iso: string | null, nowMs: number) {
  if (!iso) return "never";
  const seconds = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

const KEEP_DAYS = [7, 14, 30, 60, 90];

function size(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value >= 10 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

type Integrations = {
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
    <Card id={id} className="scroll-mt-28 p-5 sm:p-6">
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

const SECTIONS = [
  { href: "#profile", label: "Profile" },
  { href: "#schedule", label: "Schedule" },
  { href: "#whatsapp", label: "WhatsApp" },
  { href: "#storage", label: "Storage & cache" },
  { href: "#backups", label: "Backups" },
  { href: "#security", label: "Password" },
  { href: "#version", label: "Version" },
];

/** Sticky in-page jump bar — Settings is long enough to need one. */
function SectionNav() {
  return (
    <nav className="sticky top-14 z-10 -mt-1 flex gap-1 overflow-x-auto rounded-xl border border-slate-200/80 bg-white/90 p-1 backdrop-blur lg:top-16">
      {SECTIONS.map((item) => (
        <a
          key={item.href}
          href={item.href}
          className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
        >
          {item.label}
        </a>
      ))}
    </nav>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-2.5">
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-sm font-semibold text-slate-900">{value}</div>
      {hint && <div className="text-[11px] text-slate-400">{hint}</div>}
    </div>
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
  const [cache, setCache] = useState<CacheStats | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [backups, setBackups] = useState<BackupState | null>(null);
  const [version, setVersion] = useState<VersionInfo | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  // The cleaner runs every few seconds; the status line below shows how long ago the last pass was.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const clock = setInterval(() => setNowMs(Date.now()), 1000);
    let poll: ReturnType<typeof setInterval> | null = null;
    const startPolling = () => {
      if (poll || document.visibilityState !== "visible") return;
      poll = setInterval(() => {
        void (async () => {
          const res = await fetch("/api/cache", { cache: "no-store" });
          if (!res.ok) return;
          const data = (await res.json()) as { stats: CacheStats };
          setCache(data.stats);
        })();
      }, 5000);
    };
    const stopPolling = () => {
      if (poll) clearInterval(poll);
      poll = null;
    };
    startPolling();
    const onVisibility = () => (document.visibilityState === "visible" ? startPolling() : stopPolling());
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(clock);
      stopPolling();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { settings: SettingsT; integrations: Integrations };
      setS(data.settings);
      setIntegrations(data.integrations);
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/version", { cache: "no-store" });
      if (res.ok) setVersion((await res.json()) as VersionInfo);
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/cache", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { stats: CacheStats };
      setCache(data.stats);
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/backup?meta=1", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { state: BackupState };
      setBackups(data.state);
    })();
  }, []);

  async function snapshotNow() {
    setBackingUp(true);
    try {
      const res = await fetch("/api/backup", { method: "POST" });
      const data = (await res.json()) as { backup?: BackupFile; state?: BackupState; error?: string };
      if (!res.ok) throw new Error(data.error || "Backup failed");
      if (data.state) setBackups(data.state);
      toast(data.backup ? `Snapshot saved · ${size(data.backup.bytes)}` : "Snapshot saved");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Backup failed", "error");
    } finally {
      setBackingUp(false);
    }
  }

  const [restoring, setRestoring] = useState<string | null>(null);
  async function restoreSnapshot(name: string) {
    const sure = window.confirm(
      `Restore "${name}"? Everything this snapshot holds replaces what the same records hold now. The page reloads when it is done.`,
    );
    if (!sure) return;
    setRestoring(name);
    try {
      const res = await fetch("/api/backup/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ snapshot: name }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || "Restore failed");
      toast("Snapshot restored — reloading…");
      window.setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Restore failed", "error");
      setRestoring(null);
    }
  }

  const [clearingDemo, setClearingDemo] = useState(false);
  const router = useRouter();

  async function clearDemoData() {
    if (!window.confirm("Remove the sample team, sample clients and the activity feed? Real records are never touched.")) {
      return;
    }
    setClearingDemo(true);
    try {
      const res = await fetch("/api/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear-demo" }),
      });
      const d = (await res.json()) as { ok?: boolean; members?: number; clients?: number; error?: string };
      if (!d.ok) throw new Error(d.error || "Couldn't clear the sample data");
      toast(`Removed ${d.members ?? 0} sample people and ${d.clients ?? 0} sample clients`, "success");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't clear the sample data", "error");
    } finally {
      setClearingDemo(false);
    }
  }

  async function cleanNow() {
    setCleaning(true);
    try {
      const res = await fetch("/api/cache", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepDays: s?.cacheKeepDays }),
      });
      const data = (await res.json()) as { result?: { summary: string }; stats?: CacheStats; error?: string };
      if (!res.ok) throw new Error(data.error || "Clean failed");
      if (data.stats) setCache(data.stats);
      toast(data.result?.summary ?? "Cache cleaned");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Clean failed", "error");
    } finally {
      setCleaning(false);
    }
  }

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
    if (setDays.has(day)) {
      // Keep at least one working day, otherwise the daily rhythm quietly stops.
      if (setDays.size <= 1) {
        toast("Keep at least one working day.", "error");
        return;
      }
      setDays.delete(day);
    } else setDays.add(day);
    set(
      "workdays",
      Array.from(setDays)
        .sort()
        .join(","),
    );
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
      toast("Settings saved");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  if (!s || !integrations) {
    return (
      <div className="mx-auto max-w-3xl space-y-5 pb-20">
        <PageHeader title="Settings" description="Your agency details, daily schedule, WhatsApp connection, storage and login password." />
        <SectionNav />
        {[0, 1, 2].map((i) => (
          <Card key={i} className="space-y-4 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="size-9 animate-pulse rounded-xl bg-slate-100" />
              <div className="space-y-1.5">
                <div className="h-3 w-32 animate-pulse rounded bg-slate-200/80" />
                <div className="h-2.5 w-48 animate-pulse rounded bg-slate-100" />
              </div>
            </div>
            {[0, 1].map((row) => (
              <div key={row} className="h-9 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </Card>
        ))}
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
    <div className="mx-auto max-w-3xl space-y-5 pb-20">
      <PageHeader
        title="Settings"
        description="Your agency details, daily schedule, WhatsApp setup and login password"
        actions={
          <button onClick={save} disabled={!dirty || saving} className={btn.primary}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save changes
          </button>
        }
      />

      <SectionNav />

      {/* 1. Profile & Company */}
      <Section id="profile" icon={UserRound} title="Profile & agency" description="Your name and company details. Your own WhatsApp is never needed.">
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
          <Field label="Your WhatsApp Number (optional)" hint="Only if you also want Chitti to text you reminders">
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
      <Section id="schedule" icon={CalendarClock} title="Daily schedule" description="When Chitti asks your team for their daily update.">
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
          <Field label="Daily update request" hint="7:00 PM by default, in the timezone above">
            <input type="time" value={s.checkinTime} onChange={(e) => set("checkinTime", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Reminder for quiet people" hint="Nudges whoever has not replied yet">
            <input type="time" value={s.reminderTime} onChange={(e) => set("reminderTime", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Daily Wrap-up Time" hint="Your own summary of the day">
            <input type="time" value={s.summaryTime} onChange={(e) => set("summaryTime", e.target.value)} className={inputCls} />
          </Field>
        </div>

        <div className="space-y-2.5 pt-1">
          <Toggle
            checked={s.checkinEnabled}
            onChange={(v) => set("checkinEnabled", v)}
            label="Ask the team for an update every working day"
            hint="One WhatsApp message at the time above, listing each person's overdue and due tasks"
          />
          <Toggle
            checked={s.checkinEveryday}
            onChange={(v) => set("checkinEveryday", v)}
            label="Send it every day, including days off"
            hint="Off limits the daily request to the working days above"
          />
          <Toggle
            checked={s.reminderEnabled}
            onChange={(v) => set("reminderEnabled", v)}
            label="Nudge whoever stays quiet"
            hint="A single polite reminder at the reminder time, only for people who have not replied"
          />
          <Toggle
            checked={s.autoProgress}
            onChange={(v) => set("autoProgress", v)}
            label="Read replies and move tasks automatically"
            hint="Someone says 'homepage hero done, checkout in progress, blocked on copy' and the task board follows. They get a one line receipt so a wrong guess is easy to fix"
          />
          <Toggle
            checked={s.summaryEnabled}
            onChange={(v) => set("summaryEnabled", v)}
            label="Daily wrap-up for me"
            hint="One short WhatsApp note at the wrap-up time: what finished, what is behind, who still owes an update"
          />
          <Toggle
            checked={s.summaryEveryday}
            onChange={(v) => set("summaryEveryday", v)}
            label="Send the wrap-up on days off too"
            hint="On by default — turn it off if quiet weekends matter more than the numbers"
          />
          <Toggle
            checked={s.chatNotifyTeam}
            onChange={(v) => set("chatNotifyTeam", v)}
            label="Share my team chat posts on WhatsApp"
            hint="When I post in the team chat, every teammate gets the message on WhatsApp with a link to answer in their portal. Can be switched off per message"
          />
          <Toggle
            checked={s.autoIntroduce}
            onChange={(v) => set("autoIntroduce", v)}
            label="Auto-welcome new WhatsApp members"
            hint="Off by default — no automatic welcome message when adding a human member"
          />
        </div>
      </Section>

      {/* 3. WhatsApp */}
      <Section id="whatsapp" icon={MessageCircle} title="WhatsApp" description="Paste your Evolution API details right here — no server terminal needed.">
        <div className="space-y-2">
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
          <MessageCircle /> Open WhatsApp setup
        </Link>
      </Section>

      {/* 4. Storage & cache */}
      <Section
        id="storage"
        icon={HardDrive}
        title="Storage & cache"
        description="Chitti tidies its own leftovers in the background every few seconds. Nothing you can see in the app is ever deleted."
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <Stat
            label="Recordings on disk"
            value={cache ? size(cache.recordings.bytes) : "—"}
            hint={cache ? `${cache.recordings.files} file${cache.recordings.files === 1 ? "" : "s"}` : "Reading…"}
          />
          <Stat
            label="Reclaimable now"
            value={cache ? size(cache.junk.readyBytes) : "—"}
            hint={
              cache
                ? cache.junk.readyFiles > 0
                  ? `${cache.junk.readyFiles} leftover file${cache.junk.readyFiles === 1 ? "" : "s"}`
                  : "No leftovers"
                : "Reading…"
            }
          />
          <Stat
            label="Deploy logs"
            value={cache ? size(cache.deployLogs.bytes) : "—"}
            hint={
              cache
                ? `${cache.deployLogs.runs} run${cache.deployLogs.runs === 1 ? "" : "s"} · ${size(
                    cache.deployLogs.trimmableBytes,
                  )} older than ${cache.keepDays} days`
                : "Reading…"
            }
          />
          <Stat
            label="Database"
            value={cache?.databaseBytes ? size(cache.databaseBytes) : "—"}
            hint={cache ? `${cache.jobRuns} stale job key${cache.jobRuns === 1 ? "" : "s"}` : "Reading…"}
          />
        </div>

        <div className="space-y-2.5 pt-1">
          <Toggle
            checked={s.cacheAutoClean}
            onChange={(v) => set("cacheAutoClean", v)}
            label="Automatic clean"
            hint="Runs in the background on a timer — leftover uploads, orphaned recording files and old deploy logs. A pass that finds nothing costs almost nothing."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Clean every" hint="The timer checks this often and acts only when something is due">
              <select
                value={String(s.cacheAutoIntervalSec ?? 5)}
                onChange={(e) => set("cacheAutoIntervalSec", Number(e.target.value))}
                className={inputCls}
              >
                {CLEAN_EVERY.map(([sec, label]) => (
                  <option key={sec} value={sec}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Keep deploy logs for">
            <select
              value={String(s.cacheKeepDays)}
              onChange={(e) => set("cacheKeepDays", Number(e.target.value))}
              className={inputCls}
            >
                {KEEP_DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <button type="button" onClick={cleanNow} disabled={cleaning} className={btn.secondary}>
            {cleaning ? <Loader2 className="animate-spin" /> : <Eraser />} Clean now
          </button>
          <p className="flex min-w-0 items-center gap-2 text-xs text-slate-500">
            <span
              className={`size-1.5 shrink-0 rounded-full ${cache?.autoClean ? "bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.15)]" : "bg-slate-300"}`}
              aria-hidden
            />
            <span className="truncate">
              {cache?.autoClean
                ? `Automatic clean every ${cache.autoIntervalSec} s · last checked ${ago(cache.lastRunAt, nowMs)}${
                    cache.lastReport && cache.lastReport !== "Nothing to clean — cache already tidy" ? ` — ${cache.lastReport}` : ""
                  }`
                : "Automatic clean is off — only “Clean now” runs it."}
            </span>
          </p>
        </div>
      </Section>

      {/* 5. Backups */}
      <Section
        id="backups"
        icon={Archive}
        title="Backups"
        description="A copy of everything — team, clients, invoices, tasks, messages, deploy history — whenever you want it."
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <Stat
            label="Latest snapshot"
            value={backups?.latestAt ? formatDayClock(backups.latestAt, s.timezone) : "—"}
            hint={backups?.latestAt ? "Taken automatically before an update" : "None on the server yet"}
          />
          <Stat
            label="On the server"
            value={backups ? `${backups.files.length} of ${backups.retention}` : "—"}
            hint={backups ? `${size(backups.totalBytes)} total` : "Reading…"}
          />
          <Stat label="Runs automatically" value="Daily" hint="One snapshot a day, newest seven kept" />
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          <a href="/api/backup" download className={btn.primary}>
            <Archive /> Download backup
          </a>
          <button type="button" onClick={snapshotNow} disabled={backingUp} className={btn.secondary}>
            {backingUp ? <Loader2 className="animate-spin" /> : <Archive />} Snapshot now
          </button>
          <button type="button" onClick={() => void clearDemoData()} disabled={clearingDemo} className={btn.secondary}>
            {clearingDemo ? <Loader2 className="animate-spin" /> : <Trash2 />} Remove sample data
          </button>
        </div>

        {backups && backups.files.length > 0 ? (
          <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80">
            {backups.files.map((f) => (
              <div key={f.name} className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800">{f.name}</p>
                  <p className="text-[11px] text-slate-400">{new Date(f.createdAt).toLocaleString()}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-[11px] text-slate-500">{size(f.bytes)}</span>
                  <a
                    href={`/api/backup?snapshot=${encodeURIComponent(f.name)}`}
                    className="font-medium text-brand-600 hover:text-brand-700"
                  >
                    Download
                  </a>
                  <button
                    type="button"
                    onClick={() => void restoreSnapshot(f.name)}
                    disabled={restoring !== null}
                    className="font-medium text-brand-600 hover:text-brand-700 disabled:opacity-50"
                  >
                    {restoring === f.name ? "Restoring…" : "Restore"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
            No snapshot yet. The first one is taken automatically, or press Snapshot now.
          </p>
        )}

        <p className="text-[11px] leading-relaxed text-slate-400">
          Snapshots live in <code className="rounded bg-slate-100 px-1">{backups?.dir ?? "data/backups"}</code> on the
          server. They include settings and integration keys, so keep the downloaded file somewhere private. Recording
          videos are not inside the file — back up <code className="rounded bg-slate-100 px-1">data/recordings</code> separately
          if you need the media.
        </p>
      </Section>

      {/* 6. Version — the answer to "did the deploy actually land?" without any ssh. */}
      <Section
        id="version"
        icon={Rocket}
        title="Version & deploy"
        description="What this server is running right now, next to what GitHub's main branch says it should be running."
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <Stat
            label="Running here"
            value={version?.running.commit || "dev build"}
            hint={
              version?.running.builtAt
                ? new Date(version.running.builtAt).toLocaleString()
                : version
                  ? "Not stamped by the deploy script"
                  : "Reading…"
            }
          />
          <Stat
            label="Newest on GitHub"
            value={version?.latest ? version.latest.shortSha : version ? "GitHub unreachable" : "Reading…"}
            hint={
              version?.latest
                ? version.latest.date
                  ? new Date(version.latest.date).toLocaleString()
                  : version.latest.message
                : "Check the repo connection"
            }
          />
          <Stat
            label="Difference"
            value={
              version?.upToDate === true
                ? "Up to date"
                : version?.upToDate === false
                  ? "Behind"
                  : version
                    ? "Unknown"
                    : "Reading…"
            }
            hint={version?.latest?.message ? version.latest.message : undefined}
          />
        </div>

        {version?.upToDate === false && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">This server is not on the newest commit.</p>
            <p className="mt-0.5 text-amber-800">
              The deploy either did not run or did not finish. Check the Actions tab, or run{" "}
              <code className="rounded bg-amber-100 px-1">bash scripts/update-vps.sh</code> on the server.
            </p>
          </div>
        )}
        {version?.upToDate === true && (
          <p className="text-xs text-slate-500">
            Everything merged to main is live here. Nothing to do.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <a
            href={version?.compareUrl || version?.commitUrl || "https://github.com/RatuleBin/Chitti/commits/main"}
            target="_blank"
            rel="noreferrer"
            className={btn.secondary}
          >
            <Rocket /> See what changed since this build
          </a>
          <p className="text-xs text-slate-500">
            Pushing to main deploys automatically. A run stuck on &ldquo;Queued&rdquo; for more than a few minutes is a
            GitHub hiccup — cancel it and press Run workflow again.
          </p>
        </div>
      </Section>

      {/* 7. Login password */}
      <Section id="security" icon={KeyRound} title="Login password" description="Protect your dashboard with a simple password.">
        <Field label="Dashboard Password" hint="Leave blank to keep the current password. Type 'off' to turn password login off.">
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
        <div className="fixed inset-x-0 bottom-[calc(4.75rem_+_env(safe-area-inset-bottom))] z-40 flex justify-center px-4 lg:bottom-4 lg:pl-[248px]">
          <div className="flex animate-fade-in items-center gap-3 rounded-2xl bg-slate-900 py-2 pl-5 pr-2 text-sm text-white shadow-xl">
            Unsaved changes
            <button onClick={save} disabled={saving} className={btn.primary}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} Save
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
