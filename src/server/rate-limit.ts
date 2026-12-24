type Window = { count: number; resetAt: number };

/** Fixed-window limiter kept in this instance's memory. Upstash replaces it once the account exists. */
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
