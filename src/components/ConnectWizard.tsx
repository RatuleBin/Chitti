"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  ExternalLink,
  Link2,
  Loader2,
  LogOut,
  QrCode,
  RefreshCw,
  Send,
  Server,
  Smartphone,
  Users,
  Webhook,
  XCircle,
} from "lucide-react";
import { Avatar, Card, Pill, btn, inputCls } from "./ui";
import { cn, timeAgo } from "@/lib/utils";

type Status = {
  configured: boolean;
  url: string;
  instance: string;
  reachable: boolean;
  error?: string;
  exists: boolean;
  state: string;
  number: string;
  profileName: string;
  webhook: { url: string; enabled: boolean; events: string[] } | null;
  webhookOk: boolean;
  webhookSecret: boolean;
};

export type WizardMember = {
  id: number;
  name: string;
  phone: string;
  introducedAt: string | null;
  lastMessageAt: string | null;
  demo: boolean;
};

type Props = {
  assistantName: string;
  ownerName: string;
  ownerPhone: string;
  welcomedAt: string | null;
  autoIntroduce: boolean;
  members: WizardMember[];
  inviteText: string;
  checkinLabel: string;
  summaryTime: string;
  mode: "dedicated" | "personal";
  inboxMode: string;
};

function Step({
  n,
  id,
  icon: Icon,
  title,
  subtitle,
  done,
  locked,
  children,
}: {
  n: number;
  id?: string;
  icon: typeof Server;
  title: string;
  subtitle?: string;
  done: boolean;
  locked?: boolean;
  children: ReactNode;
}) {
  return (
    <Card id={id} className={cn("scroll-mt-6 p-5 sm:p-6", locked && "opacity-60")}>
      <div className="flex items-start gap-4">
        <div
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold",
            done ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-600",
          )}
        >
          {done ? <Check className="size-4.5" /> : n}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Icon className="size-4 text-emerald-600" />
            <h2 className="font-semibold text-slate-900">{title}</h2>
            {done && <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">Done</Pill>}
          </div>
          {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-4 space-y-3 text-sm text-slate-600">{children}</div>
        </div>
      </div>
    </Card>
  );
}

function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // clipboard unavailable
        }
      }}
      className={btn.secondary}
    >
      {copied ? <Check /> : <Copy />} {copied ? "Copied" : label}
    </button>
  );
}

const formatPairing = (c: string) => (c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);

export default function ConnectWizard(props: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [baseUrl, setBaseUrl] = useState(() => (typeof window !== "undefined" ? window.location.origin : ""));
  const [mode, setMode] = useState<"dedicated" | "personal">(props.mode);
  const [linkMode, setLinkMode] = useState<"qr" | "phone">(props.mode === "personal" ? "phone" : "qr");
  const [linking, setLinking] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [pairing, setPairing] = useState<string | null>(null);
  const [linkNumber, setLinkNumber] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const personal = mode === "personal";
  const [ownerName, setOwnerName] = useState(props.ownerName);

  async function switchMode(next: "dedicated" | "personal") {
    if (next === mode) return;
    setMode(next);
    setLinkMode(next === "personal" ? "phone" : "qr");
    try {
      await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsappMode: next }),
      });
      router.refresh();
      setToast({ ok: true, text: next === "personal" ? "Option B — Chitti will use your own WhatsApp number" : "Option A — Chitti will use its own number" });
    } catch {
      setToast({ ok: false, text: "Couldn't save the mode — try again." });
    }
  }
  const [ownerPhone, setOwnerPhone] = useState(props.ownerPhone);
  const [autoIntro, setAutoIntro] = useState(props.autoIntroduce);
  const linkingRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp", { cache: "no-store" });
      if (res.ok) setStatus((await res.json()) as Status);
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const linked = status?.state === "open";
  const serverOk = Boolean(status?.configured && status.reachable);

  useEffect(() => {
    const t = setInterval(load, linking && !linked ? 3000 : 20000);
    return () => clearInterval(t);
  }, [load, linking, linked]);

  const requestLink = useCallback(
    async (opts: { number?: string; silent?: boolean } = {}) => {
      if (!opts.silent) setBusy("link");
      try {
        const res = await fetch("/api/whatsapp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "connect", baseUrl, number: opts.number, allowOwnerNumber: personal }),
        });
        const data = (await res.json()) as { ok: boolean; state?: string; qr?: string | null; pairingCode?: string | null; error?: string };
        if (!res.ok || !data.ok) throw new Error(data.error || "Couldn't start linking");
        if (data.state === "open") {
          await load();
          return;
        }
        linkingRef.current = true;
        setLinking(true);
        if (data.qr) setQr(data.qr);
        if (opts.number) setPairing(data.pairingCode ?? null);
        if (opts.number && !data.pairingCode) setToast({ ok: false, text: "No pairing code returned — try the QR code instead." });
      } catch (err) {
        if (!opts.silent) setToast({ ok: false, text: err instanceof Error ? err.message : "Couldn't start linking" });
      } finally {
        if (!opts.silent) setBusy(null);
      }
    },
    [baseUrl, load, personal],
  );

  // QR codes rotate — fetch a fresh one every 20s while waiting for the scan.
  useEffect(() => {
    if (!linking || linked || linkMode !== "qr") return;
    const t = setInterval(() => void requestLink({ silent: true }), 20000);
    return () => clearInterval(t);
  }, [linking, linked, linkMode, requestLink]);

  useEffect(() => {
    if (linked && linkingRef.current) {
      linkingRef.current = false;
      setLinking(false);
      setQr(null);
      setPairing(null);
      setToast({ ok: true, text: `WhatsApp linked — ${props.assistantName} is connected 🎉` });
      router.refresh();
    }
  }, [linked, props.assistantName, router]);

  async function post(url: string, body: Record<string, unknown>, key: string, okText?: string) {
    setBusy(key);
    try {
      const res = await fetch(url, {
        method: url === "/api/settings" ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || data.ok === false) throw new Error(data.error || "Something went wrong");
      setToast({ ok: true, text: okText ?? data.message ?? "Done" });
      return true;
    } catch (err) {
      setToast({ ok: false, text: err instanceof Error ? err.message : "Something went wrong" });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const realMembers = props.members.filter((m) => !m.demo);
  const pendingIntro = realMembers.filter((m) => !m.introducedAt && !m.lastMessageAt);
  const ownerDone = Boolean(props.ownerPhone);
  const teamDone = realMembers.length > 0 && pendingIntro.length === 0;
  const live = linked && Boolean(status?.webhookOk) && ownerDone;
  const sameAsChitti =
    !personal &&
    Boolean(status?.number) &&
    ownerPhone.replace(/\D/g, "").slice(-10) === (status?.number ?? "").slice(-10) &&
    ownerPhone.replace(/\D/g, "").length >= 10;

  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">WhatsApp setup</h1>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {[
            { key: "dedicated" as const, title: "Option A · Chitti's own number", text: "A separate WhatsApp number for the assistant. Cleanest — the team chats with it, you command it." },
            { key: "personal" as const, title: "Option B · Your own number", text: "Chitti works from your personal WhatsApp. No extra SIM, but it reads and sends as you." },
          ].map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => switchMode(o.key)}
              className={cn(
                "rounded-xl border p-3 text-left transition",
                mode === o.key ? "border-emerald-500 bg-emerald-50" : "border-slate-200 bg-white hover:bg-slate-50",
              )}
            >
              <div className={cn("flex items-center gap-2 text-sm font-semibold", mode === o.key ? "text-emerald-800" : "text-slate-700")}>
                {mode === o.key && <Check className="size-4" />}
                {o.title}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">{o.text}</div>
            </button>
          ))}
        </div>
        {personal && (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span className="mt-0.5">⚠️</span>
            <p>
              With Option B, {props.assistantName} links <b>your personal WhatsApp as a second device</b>: it reads incoming chats and can send as you.
              Private conversations should not go through this number.
              {props.inboxMode === "smart" ? " Consider setting “People outside your team” to Log only or Acknowledge in Settings." : ""}
            </p>
          </div>
        )}
      </div>

      <Card className="overflow-hidden">
        <div className="grid items-center gap-4 bg-linear-to-r from-slate-950 to-slate-800 p-6 text-white sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
          <div className="text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-white/10">
              <Users className="size-6" />
            </div>
            <p className="mt-2 text-sm font-medium">Your team</p>
            <p className="text-xs text-slate-400">updates · questions · blockers</p>
          </div>
          <span className="hidden text-2xl text-slate-500 sm:block">⇄</span>
          <div className="text-center">
            <div className="relative mx-auto grid size-14 place-items-center rounded-2xl bg-linear-to-br from-emerald-400 to-teal-600 shadow-lg shadow-emerald-500/30">
              <Bot className="size-7" />
              <span className={cn("absolute -right-1 -top-1 size-3.5 rounded-full ring-2 ring-slate-900", linked ? "bg-lime-300" : "bg-amber-400")} />
            </div>
            <p className="mt-2 text-sm font-semibold">{props.assistantName}</p>
            <p className="text-xs text-slate-400">{status?.number ? `+${status.number}` : personal ? "your number · not linked" : "own number · not linked"}</p>
          </div>
          <span className="hidden text-2xl text-slate-500 sm:block">⇄</span>
          <div className="text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-white/10">
              <Crown className="size-6" />
            </div>
            <p className="mt-2 text-sm font-medium">{personal ? "You (same number)" : "You"}</p>
            <p className="text-xs text-slate-400">{personal ? "chats · self-chat commands" : props.ownerPhone ? `+${props.ownerPhone}` : "commands · summaries · alerts"}</p>
          </div>
        </div>
        {live && (
          <div className="flex flex-wrap items-center gap-3 bg-emerald-50 px-6 py-4 text-sm text-emerald-900">
            <CheckCircle2 className="size-5 text-emerald-600" />
            <span className="flex-1">
              <b>{props.assistantName} is live.</b> It checks in with your team {props.checkinLabel} and sends your summary at {props.summaryTime}.
            </span>
            <Link href="/" className={btn.secondary}>
              Go to Today <ArrowRight />
            </Link>
          </div>
        )}
      </Card>

      <Step n={1} icon={Smartphone} title={personal ? `Which phone ${props.assistantName} uses` : `Get a phone number for ${props.assistantName}`} done={linked}>
        <ul className="list-disc space-y-1.5 pl-5">
          {personal ? (
            <>
              <li>No new SIM needed — {props.assistantName} links to <b>your existing WhatsApp</b> as a linked device, next to your phone.</li>
              <li>It keeps working when your phone is offline, as long as the link stays active.</li>
              <li>Anything you send in <b>WhatsApp → “Message yourself”</b> becomes a command for {props.assistantName}.</li>
            </>
          ) : (
            <>
              <li>
                Use a <b>spare SIM or phone</b> with WhatsApp. The free <b>WhatsApp Business</b> app works great and lets you add a profile description.
              </li>
              <li>
                Set the profile name to “{props.assistantName}” and add a friendly photo so your team recognises it.
              </li>
              <li>It must be a different number from your personal one — you&apos;ll message {props.assistantName} like a colleague.</li>
              <li>Open WhatsApp on that phone at least once every 2 weeks so the linked session stays active.</li>
            </>
          )}
        </ul>
      </Step>

      <Step n={2} icon={Server} title="Connect the WhatsApp server (Evolution API)" done={serverOk}>
        {status === null ? (
          <Loader2 className="size-5 animate-spin text-slate-400" />
        ) : serverOk ? (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800">
            <CheckCircle2 className="size-4" /> Connected to <b>{status.url}</b> · instance “{status.instance}”
          </div>
        ) : status.configured ? (
          <div className="space-y-2">
            <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-rose-700">
              <XCircle className="mt-0.5 size-4 shrink-0" /> {status.error || "Evolution API is not reachable."}
            </div>
            <p className="text-xs text-slate-500">Check that EVOLUTION_API_URL is reachable from this app and EVOLUTION_API_KEY is the server&apos;s global API key.</p>
            <button onClick={load} className={btn.secondary}>
              <RefreshCw /> Check again
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <p>
              {props.assistantName} talks to WhatsApp through{" "}
              <a href="https://github.com/EvolutionAPI/evolution-api" target="_blank" rel="noreferrer" className="font-medium text-emerald-700 hover:underline">
                Evolution API <ExternalLink className="inline size-3" />
              </a>{" "}
              (the same server your original n8n workflow used). Add these environment variables and restart the app:
            </p>
            <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-emerald-200">
              {"EVOLUTION_API_URL=https://your-evolution-server.com\nEVOLUTION_API_KEY=your-global-api-key\nEVOLUTION_INSTANCE=chitti"}
            </pre>
          </div>
        )}
      </Step>

      <Step
        n={3}
        id="link"
        icon={QrCode}
        title={personal ? "Link your WhatsApp number" : `Link ${props.assistantName}'s WhatsApp`}
        subtitle={personal ? "WhatsApp → Settings → Linked devices → Link a device (or use a pairing code)." : "Connect the phone number from step 1 as a linked device."}
        done={linked}
        locked={!serverOk}
      >
        {linked && status ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-900">
            <CheckCircle2 className="size-5 text-emerald-600" />
            <span className="flex-1">
              Linked to <b>+{status.number || "…"}</b>
              {status.profileName ? ` (${status.profileName})` : ""}
            </span>
            <button
              onClick={async () => {
                if (!window.confirm(`Unlink ${props.assistantName}'s WhatsApp? It will stop sending and receiving messages until you link again.`)) return;
                if (await post("/api/whatsapp", { action: "logout" }, "logout", "WhatsApp unlinked")) await load();
              }}
              disabled={busy !== null}
              className={btn.danger}
            >
              {busy === "logout" ? <Loader2 className="animate-spin" /> : <LogOut />} Unlink / switch number
            </button>
          </div>
        ) : (
          <>
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
              {(["qr", "phone"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setLinkMode(m)}
                  disabled={!serverOk}
                  className={cn(
                    "flex-1 rounded-lg px-3 py-2 text-sm font-medium transition",
                    linkMode === m ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700",
                  )}
                >
                  {m === "qr" ? "Scan QR code" : "Use phone number instead"}
                </button>
              ))}
            </div>
            {linkMode === "qr" ? (
              <div className="grid items-center gap-5 sm:grid-cols-[auto_1fr]">
                <div className="grid size-64 place-items-center rounded-2xl border border-slate-200 bg-white p-2">
                  {qr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={qr} alt="WhatsApp QR code" className="size-full rounded-lg" />
                  ) : busy === "link" ? (
                    <Loader2 className="size-6 animate-spin text-slate-400" />
                  ) : (
                    <QrCode className="size-16 text-slate-200" />
                  )}
                </div>
                <div className="space-y-3">
                  <ol className="list-decimal space-y-1.5 pl-5">
                    <li>Open WhatsApp on {props.assistantName}&apos;s phone</li>
                    <li>
                      Tap <b>⋮</b> (Android) or <b>Settings</b> (iPhone) → <b>Linked devices</b>
                    </li>
                    <li>
                      Tap <b>Link a device</b> and scan this code
                    </li>
                  </ol>
                  <button onClick={() => requestLink()} disabled={!serverOk || busy !== null} className={btn.primary}>
                    {busy === "link" ? <Loader2 className="animate-spin" /> : qr ? <RefreshCw /> : <QrCode />} {qr ? "New QR code" : "Show QR code"}
                  </button>
                  {linking && (
                    <p className="flex items-center gap-2 text-xs text-slate-500">
                      <Loader2 className="size-3.5 animate-spin" /> Waiting for the scan… the code refreshes automatically.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    className={inputCls}
                    placeholder={`${personal ? "Your" : props.assistantName + "'s"} number with country code, e.g. 8801712345678`}
                    value={linkNumber}
                    onChange={(e) => setLinkNumber(e.target.value)}
                    inputMode="tel"
                  />
                  <button
                    onClick={() => requestLink({ number: linkNumber })}
                    disabled={!serverOk || busy !== null || linkNumber.replace(/\D/g, "").length < 10}
                    className={cn(btn.primary, "shrink-0")}
                  >
                    {busy === "link" ? <Loader2 className="animate-spin" /> : <Link2 />} Get pairing code
                  </button>
                </div>
                {pairing && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
                    <p className="text-xs font-medium uppercase tracking-wide text-emerald-700">Pairing code</p>
                    <p className="mt-1 font-mono text-3xl font-bold tracking-[0.25em] text-emerald-900">{formatPairing(pairing)}</p>
                  </div>
                )}
                <ol className="list-decimal space-y-1.5 pl-5">
                  <li>
                    On {personal ? "your" : "the"} phone open WhatsApp → <b>Linked devices</b> → <b>Link a device</b>
                  </li>
                  <li>
                    Tap <b>Link with phone number instead</b> and enter the code
                  </li>
                </ol>
                {linking && (
                  <p className="flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="size-3.5 animate-spin" /> Waiting for WhatsApp to confirm…
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </Step>

      <Step
        n={4}
        icon={Webhook}
        title="Receive messages (webhook)"
        subtitle={`Tells Evolution API to forward ${props.assistantName}'s incoming WhatsApp messages to this app.`}
        done={Boolean(status?.webhookOk)}
        locked={!status?.exists}
      >
        {status?.webhook ? (
          <div
            className={cn(
              "rounded-xl px-4 py-3 text-xs",
              status.webhookOk ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800",
            )}
          >
            <div className="font-medium">{status.webhookOk ? "Webhook active" : "Webhook needs updating"}</div>
            <div className="mt-0.5 break-all font-mono">{status.webhook.url}</div>
            <div className="mt-0.5">Events: {status.webhook.events.join(", ") || "all"}</div>
          </div>
        ) : (
          <p className="text-slate-500">No webhook configured yet.</p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className={inputCls} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://your-chitti-app.com" />
          <button
            onClick={async () => {
              if (await post("/api/whatsapp", { action: "webhook", baseUrl }, "webhook", "Webhook configured ✅")) await load();
            }}
            disabled={!status?.exists || busy !== null || !baseUrl.trim()}
            className={cn(btn.primary, "shrink-0")}
          >
            {busy === "webhook" ? <Loader2 className="animate-spin" /> : <Webhook />} {status?.webhookOk ? "Update" : "Set up automatically"}
          </button>
        </div>
        <p className="text-xs text-slate-400">
          Use the public URL of this app. If Evolution API runs on the same server or Docker network, an internal URL also works (e.g. http://chitti:3000).
          {status?.webhookSecret ? " Your WEBHOOK_SECRET is added automatically." : ""}
        </p>
      </Step>

      <Step
        n={5}
        id="owner"
        icon={Crown}
        title={personal ? "Your WhatsApp number" : "Your personal number"}
        subtitle={
          personal
            ? "Chitti links this number. Summaries and alerts arrive in the “Message yourself” chat, which is also where you give commands."
            : `${props.assistantName} only takes commands from this number, and sends your daily summary and alerts here.`
        }
        done={ownerDone}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={inputCls} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Your name, e.g. Ratul" />
          <input
            className={inputCls}
            value={ownerPhone}
            onChange={(e) => setOwnerPhone(e.target.value)}
            placeholder="Your WhatsApp, e.g. 8801712345678"
            inputMode="tel"
          />
        </div>
        {sameAsChitti && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
            That&apos;s {props.assistantName}&apos;s own number. Enter your personal number — the one you&apos;ll message {props.assistantName} from.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={async () => {
              if (await post("/api/settings", { ownerName, ownerPhone }, "owner", "Saved ✅")) router.refresh();
            }}
            disabled={busy !== null || ownerPhone.replace(/\D/g, "").length < 10 || sameAsChitti}
            className={btn.primary}
          >
            {busy === "owner" ? <Loader2 className="animate-spin" /> : <Check />} Save
          </button>
          <button
            onClick={async () => {
              if (await post("/api/actions", { action: "welcome" }, "welcome")) router.refresh();
            }}
            disabled={busy !== null || !ownerDone || !linked}
            className={btn.secondary}
            title={!linked ? "Link WhatsApp first" : undefined}
          >
            {busy === "welcome" ? <Loader2 className="animate-spin" /> : <Send />} Send me a welcome message
          </button>
          {props.welcomedAt && <span className="self-center text-xs text-emerald-700">✓ Welcome sent {timeAgo(props.welcomedAt)}</span>}
        </div>
        <p className="text-xs text-slate-400">
          The welcome message lists everything you can ask. Save {props.assistantName}&apos;s number on your phone and message it anytime.
        </p>
      </Step>

      <Step
        n={6}
        id="team"
        icon={Users}
        title={`Introduce ${props.assistantName} to your team`}
        subtitle="So nobody is surprised by messages from a new number."
        done={teamDone}
      >
        {props.members.length === 0 ? (
          <p>
            No team members yet —{" "}
            <Link href="/team" className="font-medium text-emerald-700 hover:underline">
              add your team
            </Link>{" "}
            first.
          </p>
        ) : (
          <>
            <div className="rounded-xl border border-slate-200 p-4">
              <p className="font-medium text-slate-800">1 · {personal ? "Tell your team what's happening" : "Share this in your team's WhatsApp group (recommended)"}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {personal
                  ? "Updates arrive in your normal chats, so a heads-up in the group avoids confusion. Paste this as your own message:"
                  : "Team members tap the link and say hi — that connects them and makes the new number trusted, so WhatsApp is less likely to flag it."}
              </p>
              <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 font-sans text-sm text-slate-700">{props.inviteText}</pre>
              <div className="mt-3">
                <CopyButton value={props.inviteText} label="Copy message" />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-slate-800">2 · Or let {personal ? "your number send the note automatically" : `${props.assistantName} message them directly`}</p>
                <button
                  onClick={async () => {
                    if (await post("/api/actions", { action: "introduce" }, "introduce")) router.refresh();
                  }}
                  disabled={busy !== null || !linked || pendingIntro.length === 0}
                  className={btn.primary}
                  title={!linked ? "Link WhatsApp first" : undefined}
                >
                  {busy === "introduce" ? <Loader2 className="animate-spin" /> : <Send />} Introduce to {pendingIntro.length} member
                  {pendingIntro.length === 1 ? "" : "s"}
                </button>
              </div>
              <ul className="mt-3 divide-y divide-slate-100">
                {props.members.map((m) => {
                  const state = m.demo
                    ? { label: "Demo — never sent", cls: "bg-slate-100 text-slate-500 ring-slate-200" }
                    : m.lastMessageAt
                      ? { label: "Connected ✓", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" }
                      : m.introducedAt
                        ? { label: "Intro sent", cls: "bg-sky-50 text-sky-700 ring-sky-200" }
                        : { label: "Not contacted yet", cls: "bg-amber-50 text-amber-700 ring-amber-200" };
                  return (
                    <li key={m.id} className="flex items-center gap-3 py-2.5">
                      <Avatar name={m.name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-800">{m.name}</p>
                        <p className="text-xs text-slate-400">+{m.phone}</p>
                      </div>
                      <Pill className={state.cls}>{state.label}</Pill>
                      {!m.demo && (
                        <button
                          onClick={async () => {
                            if (await post("/api/actions", { action: "introduce", memberIds: [m.id] }, `intro-${m.id}`)) router.refresh();
                          }}
                          disabled={busy !== null || !linked}
                          className="rounded-lg px-2 py-1 text-xs font-medium text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-40"
                        >
                          {busy === `intro-${m.id}` ? <Loader2 className="size-3.5 animate-spin" /> : m.introducedAt ? "Resend" : "Send intro"}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4">
              <span>
                <span className="block font-medium text-slate-800">Introduce new members automatically</span>
                <span className="text-xs text-slate-500">When you add someone to the team, {props.assistantName} sends them the intro right away.</span>
              </span>
              <input
                type="checkbox"
                checked={autoIntro}
                onChange={async (e) => {
                  const v = e.target.checked;
                  setAutoIntro(v);
                  await post("/api/settings", { autoIntroduce: v }, "auto", v ? "Auto-introduce on" : "Auto-introduce off");
                }}
                className="size-5 accent-emerald-600"
              />
            </label>
          </>
        )}
      </Step>

      {toast && (
        <div
          className={cn(
            "fixed bottom-5 right-5 z-50 max-w-sm animate-fade-in rounded-xl px-4 py-3 text-sm font-medium text-white shadow-xl",
            toast.ok ? "bg-slate-900" : "bg-rose-600",
          )}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
