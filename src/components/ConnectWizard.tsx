"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Link2,
  Loader2,
  LogOut,
  Phone,
  QrCode,
  RefreshCw,
  Send,
  Server,
  Webhook,
  XCircle,
} from "lucide-react";
import { Card, PageHeader, Pill, btn, inputCls } from "./ui";
import { cn } from "@/lib/utils";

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
};

type Props = {
  assistantName: string;
  ownerName: string;
  ownerPhone: string;
  evolutionUrl: string;
  evolutionApiKey: string;
  evolutionInstance: string;
  humanMembersCount: number;
};

const formatPairing = (c: string) => (c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);

export default function ConnectWizard(props: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [evoUrl, setEvoUrl] = useState(props.evolutionUrl);
  const [evoKey, setEvoKey] = useState(props.evolutionApiKey);
  const [evoInst, setEvoInst] = useState(props.evolutionInstance || "chitti");
  const [ownerName, setOwnerName] = useState(props.ownerName);
  const [ownerPhone, setOwnerPhone] = useState(props.ownerPhone);
  const [baseUrl, setBaseUrl] = useState(() => (typeof window !== "undefined" ? window.location.origin : ""));

  const [linkMode, setLinkMode] = useState<"qr" | "phone">("qr");
  const [linkNumber, setLinkNumber] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [pairing, setPairing] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const linkingRef = useRef(false);

  function notify(ok: boolean, text: string) {
    setToast({ ok, text });
    setTimeout(() => setToast(null), 4000);
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp", { cache: "no-store" });
      if (res.ok) setStatus((await res.json()) as Status);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const linked = status?.state === "open";
  const serverOk = Boolean(status?.configured && status.reachable);

  useEffect(() => {
    const t = setInterval(load, linking && !linked ? 3000 : 20000);
    return () => clearInterval(t);
  }, [load, linking, linked]);

  useEffect(() => {
    if (linked && linkingRef.current) {
      linkingRef.current = false;
      void Promise.resolve().then(() => {
        setLinking(false);
        setQr(null);
        setPairing(null);
        notify(true, `WhatsApp linked — ${props.assistantName} is online!`);
        router.refresh();
      });
    }
  }, [linked, props.assistantName, router]);

  async function saveServer() {
    setBusy("server");
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          evolutionUrl: evoUrl,
          evolutionApiKey: evoKey,
          evolutionInstance: evoInst || "chitti",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not save server");
      await load();
      notify(true, "Evolution API server saved");
      router.refresh();
    } catch (err) {
      notify(false, err instanceof Error ? err.message : "Failed to save");
    } finally {
      setBusy(null);
    }
  }

  async function requestLink(opts: { number?: string } = {}) {
    setBusy("link");
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "connect", baseUrl, number: opts.number }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        state?: string;
        qr?: string | null;
        pairingCode?: string | null;
        error?: string;
      };
      if (!res.ok || !data.ok) throw new Error(data.error || "Could not start linking");
      if (data.state === "open") {
        await load();
        return;
      }
      linkingRef.current = true;
      setLinking(true);
      if (data.qr) setQr(data.qr);
      if (opts.number) setPairing(data.pairingCode ?? null);
    } catch (err) {
      notify(false, err instanceof Error ? err.message : "Could not start linking");
    } finally {
      setBusy(null);
    }
  }

  async function setupWebhook() {
    setBusy("webhook");
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "webhook", baseUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || "Webhook failed");
      await load();
      notify(true, "Webhook connected");
    } catch (err) {
      notify(false, err instanceof Error ? err.message : "Webhook failed");
    } finally {
      setBusy(null);
    }
  }

  async function logoutWa() {
    if (!confirm(`Disconnect ${props.assistantName}'s WhatsApp?`)) return;
    setBusy("logout");
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      await load();
      // Only say it was unlinked when the server agrees; otherwise show why it was not.
      notify(res.ok && data.ok !== false, res.ok && data.ok !== false ? "WhatsApp unlinked" : data.error || "Could not unlink WhatsApp.");
    } finally {
      setBusy(null);
    }
  }

  async function saveOwner() {
    setBusy("owner");
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerName, ownerPhone }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Save failed");
      notify(true, "Your WhatsApp number saved");
      router.refresh();
    } catch (err) {
      notify(false, err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(null);
    }
  }

  async function sendTestWelcome() {
    setBusy("welcome");
    try {
      const res = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "welcome" }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || data.ok === false) throw new Error(data.error || "Could not send test message");
      notify(true, data.message || "Welcome message sent!");
    } catch (err) {
      notify(false, err instanceof Error ? err.message : "Failed to send");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title="WhatsApp setup"
        description={`Connect ${props.assistantName} to WhatsApp so daily check-ins reach your ${props.humanMembersCount} teammate${props.humanMembersCount === 1 ? "" : "s"} and their replies land in your inbox.`}
      />

      {/* Step 1: Evolution API Server */}
      <Card className="space-y-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
              <Server className="size-4.5" />
            </div>
            <div>
              <h2 className="font-semibold text-slate-900">1. Evolution API Server</h2>
              <p className="text-xs text-slate-500">Enter your Evolution API URL & key directly here</p>
            </div>
          </div>
          {serverOk ? (
            <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">
              <CheckCircle2 className="size-3.5" /> Connected
            </Pill>
          ) : (
            <Pill>Not connected</Pill>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <input
            value={evoUrl}
            onChange={(e) => setEvoUrl(e.target.value)}
            placeholder="https://evo.yourdomain.com"
            className={inputCls}
          />
          <input
            type="password"
            value={evoKey}
            onChange={(e) => setEvoKey(e.target.value)}
            placeholder="Global API Key"
            className={inputCls}
          />
          <input
            value={evoInst}
            onChange={(e) => setEvoInst(e.target.value)}
            placeholder="chitti"
            className={inputCls}
          />
        </div>

        {status?.configured && !status.reachable && (
          <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            <XCircle className="size-4 shrink-0" /> {status.error || "Cannot reach Evolution API URL."}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button onClick={saveServer} disabled={busy !== null || !evoUrl.trim() || !evoKey.trim()} className={btn.primary}>
            {busy === "server" ? <Loader2 className="animate-spin" /> : <Check />} Save & Connect Server
          </button>
          {status?.configured && (
            <button onClick={load} className={btn.secondary}>
              <RefreshCw /> Refresh Status
            </button>
          )}
        </div>
      </Card>

      {/* Step 2: Scan QR / Link Phone */}
      <Card className={cn("space-y-4 p-5 sm:p-6", !serverOk && "opacity-60")}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
              <QrCode className="size-4.5" />
            </div>
            <div>
              <h2 className="font-semibold text-slate-900">2. Give Chitti its own number</h2>
              <p className="text-xs text-slate-500">Link the number Chitti will chat from, WhatsApp → Linked Devices</p>
            </div>
          </div>
          {linked && (
            <Pill className="bg-emerald-50 text-emerald-700 ring-emerald-200">
              <CheckCircle2 className="size-3.5" /> Linked {status?.number ? `(+${status.number})` : ""}
            </Pill>
          )}
        </div>

        {linked && status ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <span>
              Connected to <strong>+{status.number || "WhatsApp"}</strong>
              {status.profileName ? ` (${status.profileName})` : ""}
            </span>
            <button onClick={logoutWa} disabled={busy !== null} className={btn.danger}>
              {busy === "logout" ? <Loader2 className="animate-spin" /> : <LogOut />} Unlink
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              {(["qr", "phone"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setLinkMode(m)}
                  disabled={!serverOk}
                  className={cn(
                    "rounded-lg px-3.5 py-1.5 text-xs font-medium transition",
                    linkMode === m ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500 hover:text-slate-800",
                  )}
                >
                  {m === "qr" ? "QR Code" : "Pairing Code"}
                </button>
              ))}
            </div>

            {linkMode === "qr" ? (
              <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
                <div className="grid size-56 shrink-0 place-items-center rounded-2xl border border-slate-200 bg-white p-2">
                  {qr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={qr} alt="WhatsApp QR" className="size-full rounded-lg" />
                  ) : busy === "link" ? (
                    <Loader2 className="size-6 animate-spin text-slate-400" />
                  ) : (
                    <QrCode className="size-14 text-slate-200" />
                  )}
                </div>
                <div className="space-y-3 text-xs text-slate-600">
                  <p>1. Open WhatsApp on the phone → <strong>Linked devices → Link a device</strong>.</p>
                  <p>2. Point the camera at this QR code.</p>
                  <button onClick={() => requestLink()} disabled={!serverOk || busy !== null} className={btn.primary}>
                    {busy === "link" ? <Loader2 className="animate-spin" /> : <QrCode />} {qr ? "Refresh QR" : "Generate QR Code"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={linkNumber}
                    onChange={(e) => setLinkNumber(e.target.value)}
                    placeholder="Phone with country code, e.g. 8801712345678"
                    className={inputCls}
                  />
                  <button
                    onClick={() => requestLink({ number: linkNumber })}
                    disabled={!serverOk || busy !== null || linkNumber.replace(/\D/g, "").length < 10}
                    className={btn.primary}
                  >
                    {busy === "link" ? <Loader2 className="animate-spin" /> : <Link2 />} Get Code
                  </button>
                </div>
                {pairing && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center font-mono text-2xl font-bold tracking-widest text-emerald-900">
                    {formatPairing(pairing)}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* One-click webhook row */}
        {status?.exists && (
          <div className="border-t border-slate-100 pt-4">
            <label className="mb-1 block text-xs font-medium text-slate-700">Webhook URL (receives WhatsApp replies)</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://chitti.ranstechdigital.com" className={inputCls} />
              <button onClick={setupWebhook} disabled={busy !== null || !baseUrl.trim()} className={btn.secondary}>
                {busy === "webhook" ? <Loader2 className="animate-spin" /> : <Webhook />} {status.webhookOk ? "Webhook Active" : "Connect Webhook"}
              </button>
            </div>
          </div>
        )}
      </Card>

      {/* Step 3: optional owner number */}
      <Card className="space-y-4 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <div className="grid size-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <Phone className="size-4.5" />
          </div>
          <div>
            <h2 className="font-semibold text-slate-900">3. Your number (optional)</h2>
            <p className="text-xs text-slate-500">
              Only if you want {props.assistantName} to text you reminders too. Your own WhatsApp is never connected.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Your Name (e.g. Ratul Bin)" className={inputCls} />
          <input value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="+8801712345678" className={inputCls} />
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={saveOwner} disabled={busy !== null || ownerPhone.replace(/\D/g, "").length < 10} className={btn.primary}>
            {busy === "owner" ? <Loader2 className="animate-spin" /> : <Check />} Save Number
          </button>
          {linked && props.ownerPhone && (
            <button onClick={sendTestWelcome} disabled={busy !== null} className={btn.secondary}>
              {busy === "welcome" ? <Loader2 className="animate-spin" /> : <Send />} Send Test Message
            </button>
          )}
        </div>
      </Card>

      {toast && (
        <div
          className={cn(
            "fixed bottom-5 right-5 z-50 animate-fade-in rounded-xl px-4 py-2.5 text-sm font-medium text-white shadow-lg",
            toast.ok ? "bg-slate-900" : "bg-rose-600",
          )}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
