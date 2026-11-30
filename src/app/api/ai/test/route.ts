import { NextResponse } from "next/server";
import { chatCompletion, getAIConfig, resolveModel } from "@/lib/ai";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * One-click AI connectivity check used by Settings.
 * Returns the exact provider error (bad key, no credit, blocked network, timeout)
 * instead of leaving the founder guessing why teammates stay silent.
 */
export async function POST() {
  const s = await getSettings();
  const cfg = getAIConfig();

  if (!cfg.configured) {
    return NextResponse.json({
      ok: false,
      configured: false,
      provider: cfg.provider,
      error: "No API key saved yet. Paste your OpenRouter key and click Save first.",
    });
  }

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
      provider: cfg.provider,
      model: res.model,
      latencyMs: Date.now() - started,
      sample: res.content.trim().slice(0, 80),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI provider failed";
    return NextResponse.json({
      ok: false,
      configured: true,
      provider: cfg.provider,
      latencyMs: Date.now() - started,
      error: message,
      hint: message.includes("401")
        ? "The key is rejected — copy a fresh key from openrouter.ai/keys."
        : message.includes("402")
          ? "The key has no credit left — top up at openrouter.ai/credits."
          : message.toLowerCase().includes("timeout") || message.includes("abort")
            ? "The server cannot reach the AI provider (network/firewall). Teammates will keep using offline replies."
            : "Check the key, the model name, and that the server can reach openrouter.ai.",
    });
  }
}
