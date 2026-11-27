import { DEFAULT_MODEL } from "./constants";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** OpenRouter (default, same as the original Chitti workflow) or any OpenAI-compatible API. */
export function getAIConfig() {
  const openrouter = process.env.OPENROUTER_API_KEY?.trim();
  const generic = process.env.AI_API_KEY?.trim();
  const openai = process.env.OPENAI_API_KEY?.trim();
  const apiKey = openrouter || generic || openai || "";
  const provider = openrouter ? "OpenRouter" : generic ? "Custom" : openai ? "OpenAI" : "none";
  const defaultBase = provider === "OpenAI" ? "https://api.openai.com/v1" : "https://openrouter.ai/api/v1";
  const baseUrl = (process.env.AI_BASE_URL?.trim() || defaultBase).replace(/\/+$/, "");
  const envModel = (process.env.AI_MODEL || process.env.OPENROUTER_MODEL || "").trim();
  return { apiKey, provider, baseUrl, envModel, configured: Boolean(apiKey) };
}

export function resolveModel(settingsModel: string): string {
  const cfg = getAIConfig();
  let model = cfg.envModel || settingsModel.trim() || DEFAULT_MODEL;
  if (settingsModel.trim()) model = settingsModel.trim();
  if (cfg.provider === "OpenAI" && model.includes("/")) model = model.split("/").pop() || "gpt-4o-mini";
  return model;
}

export async function chatCompletion(opts: {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  json?: boolean;
  maxTokens?: number;
}): Promise<{ content: string; model: string }> {
  const cfg = getAIConfig();
  if (!cfg.configured) throw new Error("No AI provider configured (set OPENROUTER_API_KEY)");

  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.3,
    max_tokens: opts.maxTokens ?? 900,
  };
  if (opts.json) body.response_format = { type: "json_object" };

  const call = () =>
    fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.APP_URL || "https://github.com/RatuleBin/Chitti",
        "X-Title": "Chitti AI Support Agent",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });

  let res = await call();
  if (!res.ok && opts.json && [400, 404, 422].includes(res.status)) {
    // Some models don't support response_format — retry without it.
    delete body.response_format;
    res = await call();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`AI provider error ${res.status}: ${text.slice(0, 280)}`);
  }

  const data = (await res.json()) as {
    model?: string;
    error?: { message?: string };
    choices?: { message?: { content?: unknown } }[];
  };
  if (data.error?.message) throw new Error(data.error.message);
  const raw = data.choices?.[0]?.message?.content;
  const content =
    typeof raw === "string"
      ? raw
      : Array.isArray(raw)
        ? raw
            .map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text: unknown }).text) : ""))
            .join("")
        : "";
  if (!content.trim()) throw new Error("AI provider returned an empty response");
  return { content, model: data.model || opts.model };
}
