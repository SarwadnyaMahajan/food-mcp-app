import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, streamText, type LanguageModel, type ModelMessage, type ToolSet } from "ai";

export type Provider = { name: string; model: LanguageModel };
export type ModelCall = { id: string; name: string; input: Record<string, unknown> };
export type ModelStep = { provider: string; text: string; calls: ModelCall[]; messages: ModelMessage[] };
/** One attempt at one provider. Numbers only, so it is safe to log or count. */
export type ModelUse = { provider: string; model: string; ok: boolean; status?: number; inputTokens: number; outputTokens: number; ms: number };

const FIRST_CHUNK_MS = 8_000;
const TOTAL_MS = 20_000;
const MIN_USEFUL_MS = 1_500;
const HEDGE_MS = 1_500;

/** Free tiers only, in order of preference. A provider without a key is left out. */
export function providersFromEnv(env: NodeJS.ProcessEnv = process.env): Provider[] {
  const list: Provider[] = [];
  if (env.GOOGLE_GENERATIVE_AI_API_KEY) {
    // Lite models: on the free tier the full Flash models were often overloaded (503s and timeouts, Dec 2026).
    const google = createGoogle({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY });
    list.push({ name: "gemini", model: google(env.GEMINI_MODEL ?? "gemini-3.5-flash-lite") });
    list.push({ name: "gemini-backup", model: google(env.GEMINI_BACKUP_MODEL ?? "gemini-3.1-flash-lite") });
  }
  if (env.GROQ_API_KEY) list.push({ name: "groq", model: createGroq({ apiKey: env.GROQ_API_KEY })(env.GROQ_MODEL ?? "openai/gpt-oss-120b") });
  if (env.OPENROUTER_API_KEY) {
    const openrouter = createOpenAICompatible({ name: "openrouter", baseURL: "https://openrouter.ai/api/v1", apiKey: env.OPENROUTER_API_KEY });
    list.push({ name: "openrouter", model: openrouter(env.OPENROUTER_MODEL ?? "openrouter/free") });
  }
  return list;
}

/** Remembers which providers are failing, so users do not wait for them again. */
export function createBreaker() {
  const until = new Map<string, number>();
  const failures = new Map<string, number>();
  return {
    open: (name: string, now = Date.now()) => (until.get(name) ?? 0) > now,
    success: (name: string) => {
      failures.delete(name);
      until.delete(name);
    },
    failure(name: string, err: unknown, now = Date.now()) {
      const n = (failures.get(name) ?? 0) + 1;
      failures.set(name, n);
      if (APICallError.isInstance(err) && err.statusCode === 429) {
        const wait = Number(err.responseHeaders?.["retry-after"]);
        until.set(name, now + Math.min(Number.isFinite(wait) && wait > 0 ? wait * 1000 : 60_000, 3_600_000));
      } else if (APICallError.isInstance(err) && [400, 401, 403, 404].includes(err.statusCode ?? 0)) {
        until.set(name, now + 300_000); // a bad key or model name will not fix itself
      } else if (n >= 2) {
        until.set(name, now + 60_000);
      }
    },
  };
}
export type Breaker = ReturnType<typeof createBreaker>;

type ModelInput = { instructions: string; messages: ModelMessage[]; tools?: ToolSet };
type RunOptions = {
  /** When this message must be done, as a time in milliseconds. */
  deadline?: number;
  onUse?: (use: ModelUse) => void;
  firstChunkMs?: number;
  /** How long to wait for one provider before also asking the next. */
  hedgeMs?: number;
};

const LOST_RACE = new Error("another model answered first");

async function askOne({ name, model }: Provider, breaker: Breaker, input: ModelInput, options: RunOptions, stop: AbortController): Promise<ModelStep | null> {
  const started = Date.now();
  const left = (options.deadline ?? Infinity) - started;
  const used = { provider: name, model: typeof model === "string" ? model : model.modelId };
  // The SDK's own first-chunk timer starts only after the provider answers, so a silent provider needs this one.
  const timer = setTimeout(() => stop.abort(new Error("model stayed silent")), Math.min(options.firstChunkMs ?? FIRST_CHUNK_MS, left));
  try {
    const result = streamText({
      model, ...input, maxRetries: 0, maxOutputTokens: 800, temperature: 0.2,
      timeout: { totalMs: Math.min(TOTAL_MS, left) }, abortSignal: stop.signal,
      onError: () => {}, // handled below
    });
    let text = "";
    const calls: ModelCall[] = [];
    for await (const part of result.stream) {
      if (part.type === "text-delta" || part.type === "reasoning-delta" || part.type === "tool-input-start" || part.type === "tool-call") clearTimeout(timer);
      if (part.type === "text-delta") text += part.text;
      else if (part.type === "tool-call") calls.push({ id: part.toolCallId, name: part.toolName, input: (part.input ?? {}) as Record<string, unknown> });
      else if (part.type === "error") throw part.error;
      else if (part.type === "abort") throw new Error("model timed out");
    }
    if (!text.trim() && calls.length === 0) throw new Error("empty reply");
    const [response, usage] = await Promise.all([result.response, result.usage]);
    breaker.success(name);
    options.onUse?.({ ...used, ok: true, inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0, ms: Date.now() - started });
    return { provider: name, text: text.trim(), calls, messages: response.messages };
  } catch (err) {
    if (stop.signal.reason === LOST_RACE) return null; // slower, not broken
    breaker.failure(name, err);
    options.onUse?.({ ...used, ok: false, status: APICallError.isInstance(err) ? err.statusCode : undefined, inputTokens: 0, outputTokens: 0, ms: Date.now() - started });
    // Provider errors can echo the prompt, so only the kind of failure is logged.
    console.error(JSON.stringify({ level: "warn", source: "llm", provider: name, status: APICallError.isInstance(err) ? err.statusCode : undefined, kind: err instanceof Error ? err.name : "unknown" }));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs one model step. `messages` must already be masked: this is the only place that talks to an LLM.
 * If a provider is slow, the next one is asked as well and the first good answer wins. Models only suggest,
 * so asking two cannot do anything twice. Returns null when every provider is out, which switches Genie to rules.
 */
export function runModel(providers: Provider[], breaker: Breaker, input: ModelInput, options: RunOptions = {}): Promise<ModelStep | null> {
  const waiting = [...providers];
  const running = new Set<AbortController>();
  return new Promise((resolve) => {
    let done = false;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const finish = (step: ModelStep | null) => {
      if (done) return;
      done = true;
      clearTimeout(hedge);
      for (const stop of running) stop.abort(LOST_RACE);
      resolve(step);
    };
    const startNext = () => {
      clearTimeout(hedge);
      if (done) return;
      while (waiting[0] && breaker.open(waiting[0].name)) waiting.shift();
      const provider = waiting.shift();
      if (!provider || (options.deadline ?? Infinity) - Date.now() < MIN_USEFUL_MS) {
        if (!running.size) finish(null);
        return;
      }
      const stop = new AbortController();
      running.add(stop);
      if (waiting.length) hedge = setTimeout(startNext, options.hedgeMs ?? HEDGE_MS);
      void askOne(provider, breaker, input, options, stop).then((step) => {
        running.delete(stop);
        if (step) finish(step);
        else startNext();
      });
    };
    startNext();
  });
}
