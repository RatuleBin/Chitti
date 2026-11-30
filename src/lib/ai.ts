import { DEFAULT_MODEL } from "./constants";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

const globalForAi = globalThis as unknown as { __chittiDbAiKey?: string };

export function setRuntimeAiKey(key?: string | null) {
  globalForAi.__chittiDbAiKey = (key ?? "").trim();
}

/** OpenRouter (default, same as the original Chitti workflow) or any OpenAI-compatible API. */
export function getAIConfig() {
  const openrouter = process.env.OPENROUTER_API_KEY?.trim() || globalForAi.__chittiDbAiKey || "";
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

const FALLBACK_MODELS = [
  "deepseek/deepseek-chat",
  "google/gemini-2.5-flash",
  "openai/gpt-4o-mini",
];

export async function chatCompletion(opts: {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  json?: boolean;
  maxTokens?: number;
  /** Per-attempt network timeout. Kept short so a slow provider never hangs a chat reply. */
  timeoutMs?: number;
  /** How many model candidates to try before giving up. */
  maxAttempts?: number;
  /** Wall-clock budget for the whole call, including retries. */
  totalBudgetMs?: number;
}): Promise<{ content: string; model: string }> {
  const cfg = getAIConfig();
  if (!cfg.configured) throw new Error("AI key not configured — replies are running in offline mode");

  const attemptTimeout = Math.max(5_000, opts.timeoutMs ?? 25_000);
  const budget = Math.max(attemptTimeout, opts.totalBudgetMs ?? 45_000);
  const deadline = Date.now() + budget;

  const allCandidates =
    cfg.provider === "OpenRouter"
      ? Array.from(new Set([opts.model, ...FALLBACK_MODELS]))
      : [opts.model];
  const candidates = allCandidates.slice(0, Math.max(1, opts.maxAttempts ?? 3));

  let lastErr: Error | null = null;

  for (const candidateModel of candidates) {
    const remaining = deadline - Date.now();
    if (remaining < 4_000) {
      lastErr = lastErr ?? new Error("AI provider timed out");
      break;
    }
    const body: Record<string, unknown> = {
      model: candidateModel,
      messages: opts.messages,
      temperature: opts.temperature ?? 0.3,
      max_tokens: opts.maxTokens ?? 1400,
    };
    if (opts.json) body.response_format = { type: "json_object" };

    const call = () =>
      fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.APP_URL || "https://github.com/RatuleBin/Chitti",
          "X-Title": "Chitti AI memory",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.min(attemptTimeout, remaining)),
      });

    try {
      let res = await call();
      if (!res.ok && opts.json && [400, 404, 422].includes(res.status)) {
        delete body.response_format;
        res = await call();
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        lastErr = new Error(`AI provider error ${res.status}: ${text.slice(0, 280)}`);
        if ([402, 404, 429, 500, 502, 503, 504].includes(res.status)) continue;
        throw lastErr;
      }

      const data = (await res.json()) as {
        model?: string;
        error?: { message?: string };
        choices?: { message?: { content?: unknown } }[];
      };
      if (data.error?.message) {
        lastErr = new Error(data.error.message);
        continue;
      }
      const raw = data.choices?.[0]?.message?.content;
      const content =
        typeof raw === "string"
          ? raw
          : Array.isArray(raw)
            ? raw
                .map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text: unknown }).text) : ""))
                .join("")
            : "";
      if (!content.trim()) {
        lastErr = new Error("AI provider returned an empty response");
        continue;
      }
      return { content, model: data.model || candidateModel };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr ?? new Error("All AI model candidates failed");
}
