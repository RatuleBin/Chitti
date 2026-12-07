import { NextResponse } from "next/server";
import { getEvolutionConfig } from "@/lib/evolution";
import { lastInboxSync } from "@/lib/inbox-sync";
import { getSettings } from "@/lib/settings";
import { getWhatsAppStatus } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

type StepState = "pass" | "fail" | "warn";

type Step = {
  id: string;
  title: string;
  state: StepState;
  detail: string;
  hint?: string;
};

/**
 * "WhatsApp is not working" has six different causes and they all look the same from the dashboard.
 * This walks the chain in order — settings, server reachable, instance exists, number linked,
 * webhook pointing here — and says which link is broken, in words, with the next action.
 */
export async function GET() {
  try {
    return await runCheck();
  } catch (err) {
    // A thrown error here used to leave the caller with an empty body, which is indistinguishable
    // from "the endpoint does not exist". Say what broke instead.
    console.error("[chitti] whatsapp diagnose failed:", err);
    return NextResponse.json({
      ok: false,
      headline: err instanceof Error ? `The check itself failed: ${err.message}` : "The check itself failed.",
      steps: [],
      checkedAt: new Date().toISOString(),
    });
  }
}

async function runCheck() {
  const s = await getSettings();
  const cfg = getEvolutionConfig();
  const status = await getWhatsAppStatus(s);
  const steps: Step[] = [];

  steps.push({
    id: "config",
    title: "Evolution API details saved",
    state: cfg.configured ? "pass" : "fail",
    detail: cfg.configured
      ? `Using ${cfg.url}, instance "${cfg.instance}".`
      : "Chitti has no Evolution API server URL or API key yet.",
    hint: cfg.configured
      ? undefined
      : "Paste the server URL (for example http://127.0.0.1:8080) and the global API key, then save.",
  });

  steps.push({
    id: "reachable",
    title: "Evolution API answers",
    state: !cfg.configured ? "warn" : status.reachable ? "pass" : "fail",
    detail: !cfg.configured
      ? "Not checked until the address is saved."
      : status.reachable
        ? "The server answered."
        : (status.error ?? "The server did not answer."),
    hint:
      cfg.configured && !status.reachable
        ? "Is Evolution API actually running on that address? From the VPS, curl the URL — if that fails, Chitti cannot reach it either."
        : undefined,
  });

  steps.push({
    id: "instance",
    title: `Instance "${cfg.instance}" exists`,
    state: !status.reachable ? "warn" : status.exists ? "pass" : "fail",
    detail: !status.reachable
      ? "Waiting for the server."
      : status.exists
        ? "Found it."
        : "That instance is not on the server.",
    hint:
      status.reachable && !status.exists
        ? "Press “Link a number” — Chitti creates the instance and shows the QR."
        : undefined,
  });

  const linked = status.state === "open";
  steps.push({
    id: "linked",
    title: "A WhatsApp number is linked",
    state: !status.exists ? "warn" : linked ? "pass" : "fail",
    detail: !status.exists
      ? "Waiting for the instance."
      : linked
        ? `Linked${status.number ? ` as +${status.number}` : ""}.`
        : `The instance exists but its state is “${status.state}”.`,
    hint:
      status.exists && !linked
        ? "Press “Link a number” and scan the QR with the phone that should send the messages (WhatsApp → Linked devices)."
        : undefined,
  });

  steps.push({
    id: "webhook",
    title: "Replies come back to Chitti",
    state: !linked ? "warn" : status.webhookOk ? "pass" : "fail",
    detail: !linked
      ? "Waiting for the link."
      : status.webhookOk
        ? "The webhook points at this Chitti."
        : status.webhook
          ? `The webhook points at ${status.webhook.url}${status.webhook.enabled ? "" : " (disabled)"}.`
          : "No webhook is set on the instance.",
    hint:
      linked && !status.webhookOk
        ? "Press “Connect webhook” with this app's public URL, so incoming replies reach Chitti instead of disappearing."
        : undefined,
  });

  const failing = steps.filter((step) => step.state === "fail");
  const headline =
    failing.length === 0
      ? "WhatsApp is fully connected — sends and replies both work."
      : failing[0].hint ?? failing[0].detail;

  return NextResponse.json({
    ok: failing.length === 0,
    headline,
    steps,
    inboxSync: lastInboxSync(),
    checkedAt: new Date().toISOString(),
  });
}
