import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { authenticate } from "@/core/tokens";
import type { Connection, Db } from "@/db/client";
import { mcpTokens, profiles } from "@/db/schema";
import { seededDb } from "../helpers";

let connection: Connection;
let db: Db;
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));

const { POST } = await import("@/app/api/eval/token/route");
const { GET: search } = await import("@/app/api/search/route");
const { GET: ready } = await import("@/app/api/ready/route");

beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());

let ip = 0;
const post = (body: string, from = `10.0.0.${++ip}`) =>
  POST(new Request("http://t/api/eval/token", { method: "POST", body, headers: { "x-forwarded-for": from } }));
const tokenFor = async (body: object) => ((await (await post(JSON.stringify(body))).json()) as { token: string }).token;
const veg = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };

describe("POST /api/eval/token", () => {
  it("returns only a token, tied to the requested profile", async () => {
    const res = await post(JSON.stringify(veg));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["token"]);
    expect((await authenticate(db, `Bearer ${body.token}`))?.profile).toMatchObject(veg);
  });
  it("creates a separate user every time", async () => {
    const [a, b] = await Promise.all([tokenFor(veg), tokenFor(veg)]);
    const users = await Promise.all([a, b].map(async (t) => (await authenticate(db, `Bearer ${t}`))!.userId));
    expect(users[0]).not.toBe(users[1]);
  });
  it("stores a hash, never the token", async () => {
    const token = await tokenFor(veg);
    expect(JSON.stringify(await db.select().from(mcpTokens))).not.toContain(token);
  });
  it.each([["not json", "INVALID_INPUT"], ["", "INVALID_INPUT"], ['{"diet":"keto"}', "INVALID_INPUT"], ['{"diet":"veg","city":"Paris"}', "UNSUPPORTED_CITY"], [`{"diet":"${"x".repeat(5000)}"}`, "INVALID_INPUT"]])(
    "rejects a bad body %#", async (body, code) => {
      const before = await db.$count(profiles);
      const res = await post(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe(code);
      expect(await db.$count(profiles)).toBe(before);
    },
  );
  it("limits one address to 60 a minute without affecting others", async () => {
    const statuses = [];
    for (let i = 0; i < 61; i++) statuses.push((await post("{}", "10.9.9.9")).status);
    expect(statuses.slice(0, 60).every((s) => s === 400)).toBe(true);
    expect(statuses[60]).toBe(429);
    expect((await post(JSON.stringify(veg), "10.9.9.10")).status).toBe(200);
  });
});

describe("bearer auth", () => {
  const call = (auth?: string) => search(new Request("http://t/api/search?query=dosa&max_price=400", { headers: auth ? { authorization: auth } : {} }));
  it("serves a valid token", async () => {
    const res = await call(`Bearer ${await tokenFor(veg)}`);
    expect(res.status).toBe(200);
    expect((await res.json()).restaurants.length).toBeGreaterThan(0);
  });
  it("rejects missing, malformed, unknown, expired and revoked tokens", async () => {
    const [expired, revoked] = [await tokenFor(veg), await tokenFor(veg)];
    const set = async (token: string, values: object) => {
      const { userId } = (await authenticate(db, `Bearer ${token}`))!;
      await db.update(mcpTokens).set(values).where(eq(mcpTokens.userId, userId));
    };
    await set(expired, { expiresAt: new Date(Date.now() - 1000) });
    await set(revoked, { revokedAt: new Date() });
    for (const auth of [undefined, "", "Bearer", "Bearer x", `Bearer twg_${"a".repeat(43)}`, `Bearer ${expired}`, `Bearer ${revoked}`, `Basic ${expired}`]) {
      const res = await call(auth);
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe("Bearer");
    }
  });
  it("rejects bad filters", async () => {
    const auth = `Bearer ${await tokenFor(veg)}`;
    expect((await search(new Request("http://t/api/search?max_price=abc", { headers: { authorization: auth } }))).status).toBe(400);
  });
});

describe("failures", () => {
  it("reports ready only when the catalogue is there, and hides internal errors", async () => {
    expect((await ready()).status).toBe(200);
    const real = db;
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    db = { select: () => { throw new Error("secret host db.internal"); }, transaction: () => { throw new Error("secret host db.internal"); } } as unknown as Db;
    try {
      expect((await ready()).status).toBe(503);
      const res = await post(JSON.stringify(veg));
      expect(res.status).toBe(500);
      expect(await res.text()).not.toContain("secret");
    } finally {
      db = real;
      quiet.mockRestore();
    }
  });
});
