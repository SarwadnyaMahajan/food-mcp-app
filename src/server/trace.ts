import type { ModelIo, ModelUse } from "@/agent/llm";

/**
 * Shows in LangSmith how each message was answered: every tool, every model that was asked, and how long each took.
 * During the reply this only takes notes in memory. `send` runs after the reply is out, so nobody waits for it, and it never throws.
 * Notes hold numbers and names of steps only. What people wrote is added, already masked, when LANGSMITH_TEXT is "on".
 */

type Facts = Record<string, string | number | boolean | string[] | undefined>;
type Span = { name: string; kind: "tool" | "llm"; start: number; end: number; error?: string; facts: Facts; input?: object; output?: object };
export type Trace = {
  /** Facts about the whole message. */
  note: (facts: Facts) => void;
  tool: (tool: { name: string; ok: boolean; code?: string; ms: number }) => void;
  model: (use: ModelUse, io?: ModelIo, name?: string) => void;
  /** Text must already be masked. */
  asked: (text: string) => void;
  answered: (text: string) => void;
  failed: (kind: string) => void;
  end: () => void;
  send: () => Promise<void>;
};
type Env = Record<string, string | undefined>;

const SEND_MS = 5_000;
/** After trouble, LangSmith is left alone for a while. A used-up monthly allowance answers 429. */
const REST_MS = 5 * 60_000;
const LONG_REST_MS = 60 * 60_000;
let restUntil = 0;

/** Null when tracing is not set up. */
export function startTrace(name: string, env: Env = process.env, send: typeof fetch = fetch): Trace | null {
  const apiKey = env.LANGSMITH_API_KEY?.trim();
  if (!apiKey || env.LANGSMITH_TRACING === "false" || Date.now() < restUntil) return null;
  const withText = env.LANGSMITH_TEXT === "on";
  const start = Date.now();
  let end: number | undefined;
  let error: string | undefined;
  let question: string | undefined;
  let reply: string | undefined;
  const facts: Facts = {};
  const spans: Span[] = [];

  return {
    note: (more) => void Object.assign(facts, more),
    tool: (t) => void spans.push({ name: t.name, kind: "tool", start: Date.now() - t.ms, end: Date.now(), error: t.ok ? undefined : t.code, facts: {} }),
    model: (use, io, called) => void spans.push({
      name: called ?? use.provider, kind: "llm", start: Date.now() - use.ms, end: Date.now(),
      error: use.ok || use.late ? undefined : `failed${use.status ? ` with status ${use.status}` : ""}`,
      facts: { ls_provider: use.provider, ls_model_name: use.model, ...(use.late && { late: true }) },
      input: withText && io ? { messages: io.messages } : undefined,
      output: { ...(withText && io && { text: io.text, calls: io.calls }), ...(use.ok && { usage_metadata: { input_tokens: use.inputTokens, output_tokens: use.outputTokens, total_tokens: use.inputTokens + use.outputTokens } }) },
    }),
    asked: (text) => { if (withText) question = text; },
    answered: (text) => { if (withText) reply = text; },
    failed: (kind) => { error = kind; },
    end: () => { end ??= Date.now(); },
    async send() {
      try {
        const { Client, RunTree } = await import("langsmith");
        const client = new Client({
          apiKey, apiUrl: env.LANGSMITH_ENDPOINT?.trim() || "https://api.smith.langchain.com",
          manualFlushMode: true, omitTracedRuntimeInfo: true, timeout_ms: SEND_MS, callerOptions: { maxRetries: 0 },
          fetchImplementation: async (url, init) => {
            const res = await send(url, init);
            if (!res.ok) rest(res.status);
            return res;
          },
        });
        const root = new RunTree({
          name, run_type: "chain", client, tracingEnabled: true, project_name: env.LANGSMITH_PROJECT?.trim() || "twiggy-genie",
          start_time: start, inputs: question === undefined ? {} : { message: question },
          metadata: { ...facts, release: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local" },
        });
        await root.end(reply === undefined ? {} : { reply }, error, end ?? Date.now());
        await root.postRun();
        for (const s of spans) {
          const child = root.createChild({ name: s.name, run_type: s.kind, start_time: s.start, inputs: s.input ?? {}, metadata: s.facts });
          await child.end(s.output ?? {}, s.error, s.end);
          await child.postRun();
        }
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("late")), SEND_MS); });
        await Promise.race([client.flush(), late]).finally(() => clearTimeout(timer));
      } catch {
        rest();
      }
    },
  };
}

function rest(status?: number) {
  if (Date.now() < restUntil) return;
  restUntil = Date.now() + (status === 429 || status === 401 || status === 403 ? LONG_REST_MS : REST_MS);
  console.error(JSON.stringify({ level: "warn", source: "langsmith", status }));
}

/** For tests. */
export const forgetTraceTrouble = () => { restUntil = 0; };
