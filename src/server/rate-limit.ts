import { createHash } from "node:crypto";
import { redis } from "./redis";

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
    // Only a hash leaves the server, never an address or user id.
    const id = `rl:${name}:${createHash("sha256").update(key).digest("base64url").slice(0, 22)}:${Math.floor(Date.now() / windowMs)}`;
    const count = (await redis([["INCR", id], ["PEXPIRE", id, windowMs]]))?.[0];
    return typeof count === "number" ? count <= limit : local(key);
  };
}
