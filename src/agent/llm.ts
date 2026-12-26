import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, streamText, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import type { Breaker } from "@/server/breaker";

export type Provider = { name: string; model: LanguageModel };
export type ModelCall = { id: string; name: string; input: Record<string, unknown> };
export type ModelStep = { provider: string; text: string; calls: ModelCall[]; messages: ModelMessage[] };
/** One attempt at one provider. Numbers only, so it is safe to log or count. */
export type ModelUse = { provider: string; model: string; ok: boolean; status?: number; inputTokens: number; outputTokens: number; ms: number;
  /** Another model answered first. Neither a success nor a failure. */
  late?: boolean };
/** What was asked and answered. Masked text, but still text: never log it. */
export type ModelIo = { messages: ModelMessage[]; text: string; calls: ModelCall[] };

const FIRST_CHUNK_MS = 8_000;
const TOTAL_MS = 20_000;
const MIN_USEFUL_MS = 1_500;
const HEDGE_MS = 1_500;

/** One pool per client, shared by its primary and backup models. */
export function geminiFromEnv(env: Record<string, string | undefined> = process.env) {
  const keys = new Set<string>();
  for (const suffix of ["", "_2", "_3", "_4"]) {
    const key = env["GOOGLE_GENERATIVE_AI_API_KEY" + suffix]?.trim();
    if (key) keys.add(key);
  }
  const pool = Array.from(keys, (key) => ({ key, until: 0 }));
  if (!pool.length) return undefined;

  let next = 0;
  return createGoogle({
    apiKey: pool[0]!.key,
    // Gemini generation requests have replayable JSON bodies. Retry before streaming starts.
    fetch: async (url, init) => {
      const tried = new Set<number>();
      while (true) {
        let slot = next;
        while (tried.has(slot) || pool[slot]!.until > Date.now()) {
          slot = (slot + 1) % pool.length;
          if (slot === next) return new Response("Gemini keys cooling down", { status: 429 });
        }
        const entry = pool[slot]!;
        tried.add(slot);
        next = (slot + 1) % pool.length;

        const headers = new Headers(init?.headers);
        headers.set("x-goog-api-key", entry.key);
        const response = await fetch(url, { ...init, headers });
        if (![401, 403, 429].includes(response.status)) return response;

        const now = Date.now();
        const retry = response.headers.get("retry-after")?.trim();
        const until = retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry ?? "");
        entry.until = Math.max(entry.until, until > now ? until : now + (response.status === 429 ? 60_000 : 300_000));
        if (pool.some((item, i) => !tried.has(i) && item.until <= Date.now())) {
          await response.body?.cancel();
        } else {
          return response;
        }
      }
    },
  });
}

/** Free tiers only, in order of preference. A provider without a key is left out. */
export function providersFromEnv(env: NodeJS.ProcessEnv = process.env): Provider[] {
  const list: Provider[] = [];
  const google = geminiFromEnv(env);
  if (google) {
    // Lite models: on the free tier the full Flash models were often overloaded (503s and timeouts, Dec 2026).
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

type ModelInput = { instructions: string; messages: ModelMessage[]; tools?: ToolSet };
type RunOptions = {
  /** When this message must be done, as a time in milliseconds. */
  deadline?: number;
  onUse?: (use: ModelUse, io?: ModelIo) => void;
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
    options.onUse?.({ ...used, ok: true, inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0, ms: Date.now() - started }, { messages: input.messages, text: text.trim(), calls });
    return { provider: name, text: text.trim(), calls, messages: response.messages };
  } catch (err) {
    if (stop.signal.reason === LOST_RACE) {
      options.onUse?.({ ...used, ok: false, late: true, inputTokens: 0, outputTokens: 0, ms: Date.now() - started });
      return null; // slower, not broken
    }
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
export async function runModel(providers: Provider[], breaker: Breaker, input: ModelInput, options: RunOptions = {}): Promise<ModelStep | null> {
  await breaker.sync(providers.map((p) => p.name));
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
      const late = (options.deadline ?? Infinity) - Date.now() < MIN_USEFUL_MS;
      while (!late && waiting[0] && !breaker.allows(waiting[0].name)) waiting.shift();
      const provider = waiting.shift();
      if (late || !provider) {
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
