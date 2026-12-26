import { randomUUID } from "node:crypto";
import { redis } from "./redis";

/**
 * A waiting line in front of something scarce, shared by every server. First come, first served.
 * A place in use has a time limit, so a server that dies cannot keep it for ever.
 */
type Limits = { slots: number; maxWaiting: number; maxWaitMs: number; leaseMs: number; pollMs?: number };
type Leave = () => Promise<void>;

/** 0: your turn. A higher number: your place in line. -1: the line is full. One script, so two servers cannot both take the last place. */
const ENTER = `
local id, now = ARGV[1], tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now - tonumber(ARGV[6]))
local free = tonumber(ARGV[3]) - redis.call('ZCARD', KEYS[1])
if not redis.call('ZSCORE', KEYS[2], id) then
  if redis.call('ZCARD', KEYS[2]) >= math.max(free, 0) + tonumber(ARGV[4]) then return -1 end
  redis.call('ZADD', KEYS[2], now, id)
end
local rank = redis.call('ZRANK', KEYS[2], id)
redis.call('PEXPIRE', KEYS[2], 60000)
if rank < free then
  redis.call('ZREM', KEYS[2], id)
  redis.call('ZADD', KEYS[1], now + tonumber(ARGV[5]), id)
  redis.call('PEXPIRE', KEYS[1], ARGV[5])
  return 0
end
return rank + 1`;

export function createQueue(name: string, limits: Limits) {
  const { slots, maxWaitMs, leaseMs, pollMs = 500 } = limits;
  const keys = [`q:${name}:in`, `q:${name}:wait`];
  /** The same line in this server's memory, for when Redis is away. */
  const inside = new Map<string, number>();
  const line = new Map<string, number>();
  const staleMs = maxWaitMs + 5_000;

  function enterHere(id: string, maxWaiting: number, now: number): number {
    for (const [k, end] of inside) if (end <= now) inside.delete(k);
    for (const [k, since] of line) if (since <= now - staleMs) line.delete(k);
    const free = slots - inside.size;
    if (!line.has(id)) {
      if (line.size >= Math.max(free, 0) + maxWaiting) return -1;
      line.set(id, now);
    }
    const rank = [...line.keys()].indexOf(id);
    if (rank >= free) return rank + 1;
    line.delete(id);
    inside.set(id, now + leaseMs);
    return 0;
  }

  /**
   * Waits for a turn. Returns a function that gives the place back, or null if the line is full or too slow.
   * `onWait` hears the place in line whenever it changes. With `wait: false` it takes a free place or none.
   */
  return async function enter(onWait?: (place: number) => void, { wait = true } = {}): Promise<Leave | null> {
    const id = randomUUID();
    const maxWaiting = wait ? limits.maxWaiting : 0;
    const started = Date.now();
    let told = 0;
    const leave: Leave = async () => {
      inside.delete(id);
      line.delete(id);
      await redis([["ZREM", keys[0]!, id], ["ZREM", keys[1]!, id]]);
    };
    for (;;) {
      const now = Date.now();
      const shared = await redis([["EVAL", ENTER, 2, ...keys, id, now, slots, maxWaiting, leaseMs, staleMs]]);
      const place = typeof shared?.[0] === "number" ? shared[0] : enterHere(id, maxWaiting, now);
      if (place === 0) return leave;
      if (place < 0) return null;
      if (Date.now() - started >= maxWaitMs) {
        await leave();
        return null;
      }
      if (place !== told) onWait?.((told = place));
      await new Promise((r) => setTimeout(r, pollMs));
    }
  };
}
export type Enter = ReturnType<typeof createQueue>;
