import { createHash } from "node:crypto";

type Window = { count: number; resetAt: number };

/** Fixed-window limiter kept in this instance's memory. */
export function createRateLimiter(limit: number, windowMs: number, maxKeys = 10_000) {
  const windows = new Map<string, Window>();
  return (key: string, now = Date.now()): boolean => {
    const current = windows.get(key);
    if (current && current.resetAt > now) return ++current.count <= limit;
    if (windows.size >= maxKeys) {
      for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
      if (windows.size >= maxKeys) windows.delete(windows.keys().next().value!);
    }
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  };
}

/**
 * Counts across every server instance through Upstash, when it is configured.
 * If Upstash is missing, slow or down, it falls back to this instance's memory.
 */
export function createSharedLimiter(name: string, limit: number, windowMs: number) {
  const local = createRateLimiter(limit, windowMs);
  return async (key: string): Promise<boolean> => {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return local(key);
    // Only a hash leaves the server, never an address or user id.
    const id = `rl:${name}:${createHash("sha256").update(key).digest("base64url").slice(0, 22)}:${Math.floor(Date.now() / windowMs)}`;
    try {
      const res = await fetch(`${url}/pipeline`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify([["INCR", id], ["PEXPIRE", id, windowMs]]),
        signal: AbortSignal.timeout(800),
      });
      const [incr] = (await res.json()) as { result?: number }[];
      if (!res.ok || typeof incr?.result !== "number") throw new Error(`status ${res.status}`);
      return incr.result <= limit;
    } catch (err) {
      console.error("shared rate limit unavailable:", err instanceof Error ? err.message : "unknown");
      return local(key);
    }
  };
}
