import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cached } from "@/core/cached";
import { msToNextStep } from "@/core/orders";
import type { Db } from "@/db/client";
import { createBreaker, type Shared } from "@/server/breaker";
import { isOverload, respond } from "@/server/http";
import { createQueue } from "@/server/queue";
import { createSharedLimiter } from "@/server/rate-limit";
import { forgetRedisTrouble, redis } from "@/server/redis";
import { deviceName } from "@/server/session";
import { forgetSwitches, isOff } from "@/server/switches";
import { speak } from "@/voice/elevenlabs";

const status = (statusCode: number, retry?: string) => ({ statusCode, responseHeaders: retry ? { "retry-after": retry } : {} });
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

describe("circuit breaker", () => {
  it("opens, lets one trial through, and closes when it works", () => {
    const b = createBreaker();
    b.failure("a", undefined, { now: 0 });
    expect(b.allows("a", 1)).toBe(true); // one failure can be chance
    b.failure("a", undefined, { now: 1 });
    expect(b.allows("a", 59_000)).toBe(false);
    expect([b.allows("a", 60_002), b.allows("a", 60_003), b.allows("a", 60_004)]).toEqual([true, false, false]);
    b.success("a");
    expect(b.allows("a", 60_005)).toBe(true);
  });
  it("rests again when the trial fails", () => {
    const b = createBreaker();
    b.failure("a", undefined, { now: 0 });
    b.failure("a", undefined, { now: 0 });
    expect(b.allows("a", 60_001)).toBe(true);
    b.failure("a", undefined, { now: 60_002 });
    expect(b.allows("a", 100_000)).toBe(false);
  });
  it("follows the wait a service asks for, within an hour", () => {
    const b = createBreaker();
    b.failure("a", status(429, "5"), { now: 0 });
    b.failure("b", status(429, "999999"), { now: 0 });
    b.failure("c", status(401), { now: 0 });
    expect([b.allows("a", 4_999), b.allows("a", 5_001)]).toEqual([false, true]);
    expect([b.allows("b", 3_599_999), b.allows("b", 3_600_001)]).toEqual([false, true]);
    expect([b.allows("c", 299_999), b.allows("c", 300_001)]).toEqual([false, true]);
  });
  it("one odd message cannot close a service for everybody", () => {
    const b = createBreaker();
    b.failure("a", status(400), { now: 0 });
    expect(b.allows("a", 1)).toBe(true);
  });
  it("tells other servers, and survives when it cannot", async () => {
    const store = new Map<string, number>();
    const shared: Shared = { tell: async (n, t) => store.set(n, t), ask: async (ns) => ns.map((n) => store.get(n) ?? null) };
    const [one, two] = [createBreaker(shared), createBreaker(shared)];
    one.failure("a", status(429));
    expect(two.allows("a")).toBe(true);
    await two.sync(["b", "a"]);
    expect([two.allows("a"), two.allows("b")]).toEqual([false, true]);
    const alone = createBreaker({ tell: () => Promise.reject(new Error("x")), ask: () => Promise.reject(new Error("x")) });
    alone.failure("a", status(429));
    await alone.sync(["a"]);
    expect(alone.allows("a")).toBe(false);
  });
});

describe("waiting line", () => {
  const limits = { slots: 2, maxWaiting: 2, maxWaitMs: 200, leaseMs: 5_000, pollMs: 5 };
  it("never lets more in than there are places, serves in order, and turns away the rest", async () => {
    const enter = createQueue("t", limits);
    const [a, b] = [await enter(), await enter()];
    const order: string[] = [];
    const heard: number[] = [];
    const c = enter((n) => heard.push(n)).then((l) => { order.push("c"); return l; });
    const d = enter((n) => heard.push(n)).then((l) => { order.push("d"); return l; });
    await new Promise((r) => setTimeout(r, 20));
    const late = vi.fn();
    expect(await enter(late)).toBeNull(); // the line is full
    expect(late).not.toHaveBeenCalled(); // turned away at once, not after a wait
    expect(heard).toEqual([1, 2]);
    await a!();
    await c;
    await b!();
    await d;
    expect(order).toEqual(["c", "d"]);
  });
  it("gives up after the longest wait and frees the place in line", async () => {
    const enter = createQueue("t", { ...limits, slots: 1, maxWaiting: 1, maxWaitMs: 30 });
    const leave = await enter();
    expect(await enter()).toBeNull();
    await leave!();
    expect(await enter()).not.toBeNull();
  });
  it("frees the place of someone who never left", async () => {
    const enter = createQueue("t", { ...limits, slots: 1, leaseMs: 20 });
    await enter();
    expect(await enter()).not.toBeNull();
  });
  it("background work never waits or joins the line", async () => {
    const enter = createQueue("t", { ...limits, slots: 1 });
    const leave = await enter(undefined, { wait: false });
    expect(leave).not.toBeNull();
    expect(await enter(undefined, { wait: false })).toBeNull();
  });
  it("50 at once: at most two are ever inside", async () => {
    const enter = createQueue("t", { ...limits, maxWaiting: 50, maxWaitMs: 5_000, pollMs: 1 });
    let [now, most, done] = [0, 0, 0];
    await Promise.all(Array.from({ length: 50 }, async () => {
      const leave = await enter();
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 2));
      now--; done++;
      await leave!();
    }));
    expect({ most, done }).toEqual({ most: 2, done: 50 });
  });
});

describe("with Redis", () => {
  let replies: (commands: string[][]) => unknown;
  let calls = 0;
  beforeEach(() => {
    calls = 0;
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "t");
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      calls++;
      const out = replies(JSON.parse(init.body as string) as string[][]);
      return out instanceof Error ? Promise.reject(out) : Response.json(out);
    });
    forgetRedisTrouble();
    forgetSwitches();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); forgetRedisTrouble(); forgetSwitches(); });

  it("stops asking a broken Redis, keeps counting by itself, and comes back", async () => {
    const log = quiet();
    vi.useFakeTimers();
    replies = () => new Error("down");
    const allow = createSharedLimiter("x", 2, 60_000);
    expect([await allow("k"), await allow("k"), await allow("k")]).toEqual([true, true, false]);
    expect(calls).toBe(2);
    replies = () => [{ result: 1 }, { result: 1 }];
    vi.advanceTimersByTime(10_001);
    expect(await allow("k")).toBe(true);
    expect(calls).toBe(3);
    log.mockRestore();
  });
  it("treats an error inside a reply as a failure", async () => {
    const log = quiet();
    replies = () => [{ error: "ERR" }];
    expect(await redis([["GET", "x"]])).toBeNull();
    log.mockRestore();
  });
  it("switches things off, remembers it for a while, and keeps the last answer when Redis goes away", async () => {
    const log = quiet();
    vi.useFakeTimers();
    replies = () => [{ result: ["1", null, null] }];
    expect([await isOff("ai"), await isOff("voice"), await isOff("orders")]).toEqual([true, false, false]);
    expect(calls).toBe(1);
    replies = () => new Error("down");
    vi.advanceTimersByTime(15_001);
    expect(await isOff("ai")).toBe(true);
    replies = () => [{ result: [null, null, null] }];
    vi.advanceTimersByTime(15_001);
    expect(await isOff("ai")).toBe(false);
    vi.stubEnv("TWIGGY_OFF", "voice, orders");
    expect([await isOff("voice"), await isOff("orders")]).toEqual([true, true]);
    log.mockRestore();
  });
  it("voice: a bad recording is not the service's fault, but being out of credits is", async () => {
    const log = quiet();
    vi.stubEnv("ELEVENLABS_API_KEY", "k");
    let asked = 0;
    let code = 400;
    vi.stubGlobal("fetch", async (url: string) => (url.includes("redis.test") ? Response.json([{ result: [null, null, null] }]) : (asked++, new Response("", { status: code }))));
    const tryIt = () => speak("hi").then(() => "ok", (e: { code: string }) => e.code);
    for (let i = 0; i < 3; i++) await tryIt();
    expect(asked).toBe(3);
    code = 401;
    expect(await tryIt()).toBe("VOICE_OFF");
    expect(await tryIt()).toBe("VOICE_OFF");
    expect(asked).toBe(4);
    log.mockRestore();
  });
});

describe("small things that add up", () => {
  it("many readers share one read, and a failed read is not kept", async () => {
    const db = {} as Db;
    let reads = 0;
    const list = cached(1_000, async (_db, key) => { if (++reads === 1) throw new Error("x"); return key; });
    await expect(list(db, "a")).rejects.toThrow("x");
    expect(await Promise.all([list(db, "a"), list(db, "a"), list(db, "a")])).toEqual(["a", "a", "a"]);
    expect(reads).toBe(2);
    expect(await list({} as Db, "a")).toBe("a");
    expect(reads).toBe(3);
  });
  it("knows when an order's next step is due", () => {
    const at = (status: string, seconds: number) => msToNextStep({ deliver_at: null, status: status as never, placed_at: new Date(0).toISOString() }, seconds * 1000);
    expect([at("PLACED", 0), at("ACCEPTED", 30), at("OUT_FOR_DELIVERY", 239), at("OUT_FOR_DELIVERY", 300), at("DELIVERED", 1), at("CANCELLED", 1)]).toEqual([20_000, 45_000, 1_000, 0, null, null]);
  });
  it("says it is busy when no database connection is free, also when the error is wrapped", async () => {
    const err = new Error("query failed", { cause: new Error("timeout exceeded when trying to connect") });
    expect([isOverload(err), isOverload(new Error("syntax error")), isOverload("x")]).toEqual([true, false, false]);
    const res = await respond(() => Promise.reject(err));
    expect([res.status, res.headers.get("retry-after")]).toEqual([503, "5"]);
    expect(await res.text()).toContain("very busy");
  });
  it("names devices", () => {
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0")).toBe("Edge on Windows");
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1")).toBe("Safari on iPhone");
    expect(deviceName("Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect([deviceName(null), deviceName("<script>")]).toEqual(["Unknown device", "Unknown device"]);
  });
});
