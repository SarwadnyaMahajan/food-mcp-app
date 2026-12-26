import { redis } from "./redis";

/**
 * Off switches for an emergency. They work within 15 seconds on every server, without a new release:
 * npm run switch -- ai off
 */
export const SWITCHES = ["ai", "voice", "orders"] as const;
export type Switch = (typeof SWITCHES)[number];
export const switchKey = (name: Switch) => `off:${name}`;

const FRESH_MS = 15_000;
let off = new Set<string>();
let readAt = 0;
let reading: Promise<void> | undefined;

async function read(): Promise<void> {
  const values = (await redis([["MGET", ...SWITCHES.map(switchKey)]]))?.[0] as (string | null)[] | undefined;
  readAt = Date.now();
  // If Redis is away, the last known answer stays.
  if (values) off = new Set(SWITCHES.filter((_, i) => values[i]));
}

export async function isOff(name: Switch): Promise<boolean> {
  // Also possible in the settings, for a site without Redis.
  if (process.env.TWIGGY_OFF?.split(",").some((s) => s.trim() === name)) return true;
  if (Date.now() - readAt > FRESH_MS) await (reading ??= read().finally(() => { reading = undefined; }));
  return off.has(name);
}

/** For tests. */
export const forgetSwitches = () => { readAt = 0; off = new Set(); };
