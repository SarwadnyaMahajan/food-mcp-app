import { createBreaker } from "./breaker";
import { redis } from "./redis";

const key = (name: string) => `cb:${name}`;

/** When one server finds a service broken, the others stop trying it too. */
export const createSharedBreaker = () =>
  createBreaker({
    tell: (name, until) => redis([["SET", key(name), until, "PX", Math.max(1, until - Date.now())]]),
    ask: async (names) => ((await redis([["MGET", ...names.map(key)]]))?.[0] as (string | null)[] | undefined ?? []).map((v) => Number(v) || null),
  });
