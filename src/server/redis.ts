import { createBreaker } from "./breaker";

const breaker = createBreaker();
const TIMEOUT_MS = 800;

/**
 * The one door to Upstash Redis, which holds short-lived counters and never anything personal.
 * Returns null when Redis is missing, slow or down, and every caller then works from its own memory.
 * After two failures in a row it is left alone for ten seconds, so an outage costs users no waiting.
 */
export async function redis(commands: (string | number)[][], timeoutMs = TIMEOUT_MS): Promise<unknown[] | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token || !breaker.allows("redis")) return null;
  try {
    const res = await fetch(`${url}/pipeline`, {
      method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(commands), signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const replies = (await res.json()) as { result?: unknown; error?: string }[];
    if (!Array.isArray(replies) || replies.some((r) => r.error)) throw new Error("a command failed");
    breaker.success("redis");
    return replies.map((r) => r.result ?? null);
  } catch (err) {
    breaker.failure("redis", undefined, { restMs: 10_000 });
    console.error(JSON.stringify({ level: "warn", source: "redis", message: err instanceof Error ? err.message : "unknown" }));
    return null;
  }
}

/** For tests, which take Redis away and bring it back. */
export const forgetRedisTrouble = () => breaker.success("redis");
