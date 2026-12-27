// LLM access with a deadline, a provider chain (Groq, then Gemini), a daily call
// budget and a per-minute cap. Returns null instead of throwing: every caller has a
// fallback. Low-priority calls (commentary) only use half the per-minute cap and 70%
// of the daily budget, and pause for a minute after a 429, so Ask and chat moderation
// always have room on a free tier.
import type { Config } from "../config";

export interface LlmRequest {
  system: string;
  user: string;
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number; // total deadline across providers
  priority?: "high" | "low"; // default high
}

export interface Llm {
  complete(req: LlmRequest): Promise<string | null>;
  enabled(): boolean;
}

type Provider = { name: string; call: (r: LlmRequest, signal: AbortSignal) => Promise<string | null> };

function groq(key: string, model: string): Provider {
  return {
    name: "groq",
    async call(r, signal) {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        signal,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: r.temperature ?? 0.7,
          max_tokens: r.maxTokens ?? 120,
          messages: [
            { role: "system", content: r.system },
            { role: "user", content: r.user },
          ],
          ...(r.json ? { response_format: { type: "json_object" } } : {}),
        }),
      });
      if (!res.ok) throw new Error(`groq ${res.status}`);
      const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return j.choices?.[0]?.message?.content ?? null;
    },
  };
}

function gemini(key: string, model: string): Provider {
  return {
    name: "gemini",
    async call(r, signal) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        signal,
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: r.system }] },
          contents: [{ role: "user", parts: [{ text: r.user }] }],
          generationConfig: {
            temperature: r.temperature ?? 0.7,
            // Gemini 3+ models always think a little, and thinking tokens count against
            // maxOutputTokens, so leave headroom or a short reply can come back empty.
            maxOutputTokens: (r.maxTokens ?? 120) + (model.includes("2.5") ? 0 : 512),
            ...(r.json ? { responseMimeType: "application/json" } : {}),
            ...(model.includes("2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
          },
        }),
      });
      if (!res.ok) throw new Error(`gemini ${res.status}`);
      const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? null;
    },
  };
}

export function createLlm(cfg: Pick<Config, "groq" | "gemini" | "llmDailyBudget" | "llmRpm">): Llm {
  const providers: Provider[] = [];
  if (cfg.groq.key) providers.push(groq(cfg.groq.key, cfg.groq.model));
  if (cfg.gemini.key) providers.push(gemini(cfg.gemini.key, cfg.gemini.model));
  let day = new Date().toISOString().slice(0, 10);
  let used = 0;
  let lastLog = 0;
  let recent: number[] = []; // call times in the last minute
  let lowPausedUntil = 0; // set after a 429

  return {
    enabled: () => providers.length > 0 && used < cfg.llmDailyBudget,
    async complete(req) {
      const today = new Date().toISOString().slice(0, 10);
      if (today !== day) {
        day = today;
        used = 0;
      }
      if (providers.length === 0 || used >= cfg.llmDailyBudget) return null;
      const now = Date.now();
      recent = recent.filter((t) => now - t < 60_000);
      if (req.priority === "low") {
        if (now < lowPausedUntil || recent.length >= Math.floor(cfg.llmRpm / 2) || used >= cfg.llmDailyBudget * 0.7) return null;
      } else if (recent.length >= cfg.llmRpm) return null;
      const deadline = Date.now() + (req.timeoutMs ?? 2500);
      for (const p of providers) {
        const left = deadline - Date.now();
        if (left < 200) break;
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), left);
        try {
          used += 1;
          recent.push(Date.now());
          const out = (await p.call(req, ctl.signal))?.trim();
          if (out) return out;
        } catch (e) {
          if (/\b429\b/.test((e as Error).message)) lowPausedUntil = Date.now() + 60_000;
          if (Date.now() - lastLog > 60_000) {
            lastLog = Date.now();
            console.warn(`[llm] ${p.name} failed: ${(e as Error).message}`);
          }
        } finally {
          clearTimeout(timer);
        }
      }
      return null;
    },
  };
}

/** Parse a JSON object out of a model reply, tolerating code fences. */
export function parseJson<T>(text: string | null): T | null {
  if (!text) return null;
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}

/** Every number in `text` must appear in `allowed`. Returns the ones that don't. */
export function unknownNumbers(text: string, allowed: Set<string>): string[] {
  const found = text.match(/\d+(?:\.\d+)?/g) ?? [];
  return found.filter((n) => !allowed.has(n) && !allowed.has(String(Number(n))));
}

export function numbersIn(...texts: string[]): Set<string> {
  const set = new Set<string>();
  for (const t of texts) for (const n of t.match(/\d+(?:\.\d+)?/g) ?? []) {
    set.add(n);
    set.add(String(Number(n)));
  }
  return set;
}
