import { NextResponse } from "next/server";
import { chatCompletion, getAIConfig, looksLikeOpenRouterKey, resolveModel } from "@/lib/ai";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type KeyProbe = {
  ok: boolean;
  status?: number;
  label?: string;
  limit?: number | null;
  usage?: number | null;
  isFreeTier?: boolean | null;
  error?: string;
};

/** Ask the provider who this key belongs to — catches auth problems before any model call. */
async function probeKey(baseUrl: string, apiKey: string): Promise<KeyProbe> {
  try {
    const res = await fetch(`${baseUrl}/key`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(12_000),
    });
    const raw = await res.text().catch(() => "");
    if (!res.ok) return { ok: false, status: res.status, error: raw.slice(0, 220) || `HTTP ${res.status}` };
    const data = JSON.parse(raw || "{}") as {
      data?: { label?: string; limit?: number | null; usage?: number | null; is_free_tier?: boolean };
    };
    return {
      ok: true,
      status: res.status,
      label: data.data?.label ?? undefined,
      limit: data.data?.limit ?? null,
      usage: data.data?.usage ?? null,
      isFreeTier: data.data?.is_free_tier ?? null,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Request failed" };
  }
}

function explain(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("missing authentication header") || m.includes("no auth credentials"))
    return "The provider received no usable key. Save the key again from Settings (it now wins over .env), then test.";
  if (m.includes("401") || m.includes("invalid api key") || m.includes("user not found"))
    return "The key is rejected — copy a fresh one from openrouter.ai/keys.";
  if (m.includes("402") || m.includes("insufficient"))
    return "This key has no credit left — top up at openrouter.ai/credits.";
  if (m.includes("429")) return "Rate limited — wait a minute and test again.";
  if (/timeout|abort/i.test(message))
    return "The server could not finish reaching the provider in time (network/firewall). Teammates keep answering offline.";
  if (/fetch failed|enotfound|econn|network/i.test(message))
    return "The server cannot reach the provider at all (DNS/firewall). Teammates keep answering offline.";
  return "Check the key, the model name, and that the server can reach openrouter.ai.";
}

/**
 * One-click AI connectivity check used by Settings.
 * Reports which key/base URL is in use (never the full key), what the provider says
 * about the key itself, and then a tiny completion — so failures are self-explanatory.
 */
export async function POST() {
  const s = await getSettings();
  const cfg = getAIConfig();

  const diagnostics = {
    provider: cfg.provider,
    keySource: cfg.source,
    maskedKey: cfg.maskedKey,
    keyFormatOk: cfg.provider === "OpenRouter" ? looksLikeOpenRouterKey(cfg.apiKey) : Boolean(cfg.apiKey),
    baseUrl: cfg.baseUrl,
    model: resolveModel(s.model),
  };

  if (!cfg.configured) {
    return NextResponse.json({
      ok: false,
      configured: false,
      ...diagnostics,
      error: "No API key saved yet. Paste your OpenRouter key and click Save first.",
      hint: "Paste the key, press Save, then test again.",
    });
  }

  const keyProbe = await probeKey(cfg.baseUrl, cfg.apiKey);

  const started = Date.now();
  try {
    const res = await chatCompletion({
      model: resolveModel(s.model),
      timeoutMs: 15_000,
      maxAttempts: 1,
      totalBudgetMs: 18_000,
      maxTokens: 16,
      temperature: 0,
      messages: [
        { role: "system", content: "Reply with the single word: ready" },
        { role: "user", content: "ping" },
      ],
    });
    return NextResponse.json({
      ok: true,
      configured: true,
      ...diagnostics,
      keyProbe,
      model: res.model,
      latencyMs: Date.now() - started,
      sample: res.content.trim().slice(0, 80),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI provider failed";
    return NextResponse.json({
      ok: false,
      configured: true,
      ...diagnostics,
      keyProbe,
      latencyMs: Date.now() - started,
      error: message,
      hint: explain(keyProbe.ok ? message : `key check failed: ${keyProbe.error ?? ""}`),
    });
  }
}
