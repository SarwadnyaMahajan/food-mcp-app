/** Tells other servers that a service is down, and asks what they know. Both may quietly do nothing. */
export type Shared = {
  tell: (name: string, until: number) => Promise<unknown>;
  ask: (names: string[]) => Promise<(number | null)[]>;
};

const REST_MS = 60_000;
const LONGEST_REST_MS = 3_600_000;
/** After a rest, one request tries the service. The others wait this long for its answer. */
const TRIAL_MS = 10_000;

/** Only the numbers are read, so any client's error fits. */
const facts = (err: unknown) => {
  const e = (err ?? {}) as { statusCode?: number; responseHeaders?: Record<string, string> };
  return { status: e.statusCode, retryAfter: Number(e.responseHeaders?.["retry-after"]) };
};

/**
 * A circuit breaker. Closed: requests pass. Open: a failing service is skipped, so nobody waits for it.
 * Half open: after the rest, a single request tries it. If that works everyone may use it again, if not it rests again.
 */
export function createBreaker(shared?: Shared) {
  const until = new Map<string, number>();
  const failures = new Map<string, number>();
  const rest = (name: string, time: number) => {
    until.set(name, time);
    void shared?.tell(name, time).catch(() => {});
  };
  return {
    /** True if this request may use the service. After a rest, the first to ask becomes the trial. */
    allows(name: string, now = Date.now()): boolean {
      const time = until.get(name);
      if (time === undefined) return true;
      if (time > now) return false;
      until.set(name, now + TRIAL_MS);
      return true;
    },
    success(name: string) {
      failures.delete(name);
      until.delete(name);
    },
    failure(name: string, err?: unknown, { now = Date.now(), restMs = REST_MS } = {}) {
      const n = (failures.get(name) ?? 0) + 1;
      failures.set(name, n);
      const { status, retryAfter } = facts(err);
      if (status === 429) rest(name, now + Math.min(retryAfter > 0 ? retryAfter * 1000 : restMs, LONGEST_REST_MS));
      else if (status && [401, 403, 404].includes(status)) rest(name, now + 300_000); // a bad key or model name will not fix itself
      // A 400 can be caused by one odd message, so a single one never closes a service for everybody.
      else if (n >= 2) rest(name, now + restMs);
    },
    /** Learns which services other servers found broken. */
    async sync(names: string[], now = Date.now()): Promise<void> {
      if (!shared || !names.length) return;
      const times = await shared.ask(names).catch(() => []);
      times.forEach((time, i) => {
        const name = names[i]!;
        if (time && time > now && time > (until.get(name) ?? 0)) until.set(name, Math.min(time, now + LONGEST_REST_MS));
      });
    },
  };
}
export type Breaker = ReturnType<typeof createBreaker>;
