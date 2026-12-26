import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Connection, Db } from "@/db/client";
import { accounts, profiles, users } from "@/db/schema";
import { seededDb } from "../helpers";

let connection: Connection;
let db: Db;
// Next.js runs this once the reply is sent. There is no Next.js server here, so it runs straight away.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => Promise<void>) => void work() }));
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
const auth = await import("@/app/api/auth/[...all]/route");
const profile = await import("@/app/api/profile/route");
const tokens = await import("@/app/api/profile/token/route");
const chat = await import("@/app/api/chat/route");
const cart = await import("@/app/api/cart/route");
const orderStream = await import("@/app/api/orders/[id]/stream/route");
const mcp = await import("@/app/mcp/route");

beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());

const SITE = "http://localhost:3000";
let ip = 0;
const req = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new Request(SITE + path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", host: "localhost:3000", ...(method !== "GET" && { origin: SITE }), "x-forwarded-for": `10.1.0.${++ip}`, ...headers } });
const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
let n = 0;
async function signUp(withProfile = true) {
  const email = `user${++n}@example.com`;
  const res = await auth.POST(req("/api/auth/sign-up/email", "POST", { name: "Asha", email, password: "correct horse" }));
  expect(res.status).toBe(200);
  const cookie = cookieOf(res);
  if (withProfile) expect((await profile.PUT(req("/api/profile", "PUT", mine, { cookie }))).status).toBe(200);
  return { email, cookie, setCookie: res.headers.getSetCookie().join("\n") };
}
const mine = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 400, address: "42 Secret Lane, Indiranagar", address_label: "Home" };
const ask = async (cookie: string, text: string, conversation_id?: string) => {
  const res = await chat.POST(req("/api/chat", "POST", { text, client_message_id: `client-${++n}`, conversation_id }, { cookie }));
  return { status: res.status, events: (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l)) };
};

describe("accounts", () => {
  it("signs up, signs in, and keeps the password hashed and the cookie locked down", async () => {
    const { email, setCookie } = await signUp(false);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(JSON.stringify(await db.select().from(accounts))).not.toContain("correct horse");
    expect((await auth.POST(req("/api/auth/sign-in/email", "POST", { email, password: "correct horse" }))).status).toBe(200);
    expect((await auth.POST(req("/api/auth/sign-in/email", "POST", { email, password: "wrong password" }))).status).toBe(401);
    expect((await auth.POST(req("/api/auth/sign-up/email", "POST", { name: "A", email: "short@example.com", password: "short" }))).status).toBe(400);
  });
  it("cannot set internal fields at sign-up", async () => {
    await auth.POST(req("/api/auth/sign-up/email", "POST", { name: "E", email: "evil@example.com", password: "correct horse", isEval: true, emailVerified: true }));
    const [row] = await db.select().from(users).where(eq(users.email, "evil@example.com"));
    expect(row).toMatchObject({ isEval: false, emailVerified: false });
  });
  it("slows down password guessing", async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await auth.POST(req("/api/auth/sign-in/email", "POST", { email: "a@example.com", password: "guess guess" }, { "x-forwarded-for": "9.9.9.9" }))).status;
    expect(last).toBe(429);
  });
  it("signing out ends the session", async () => {
    const { cookie } = await signUp();
    expect((await profile.GET(req("/api/profile", "GET", undefined, { cookie }))).status).toBe(200);
    expect((await auth.POST(req("/api/auth/sign-out", "POST", {}, { cookie }))).status).toBe(200);
    expect((await profile.GET(req("/api/profile", "GET", undefined, { cookie }))).status).toBe(401);
  });
});

describe("profile", () => {
  it("is required before ordering, saved, and editable", async () => {
    const { cookie } = await signUp(false);
    expect((await ask(cookie, "dosa")).status).toBe(403);
    await profile.PUT(req("/api/profile", "PUT", mine, { cookie }));
    await profile.PUT(req("/api/profile", "PUT", { ...mine, budget: 900 }, { cookie }));
    expect((await (await profile.GET(req("/api/profile", "GET", undefined, { cookie }))).json()).profile).toMatchObject({ ...mine, budget: 900 });
  });
  it.each([{ address: "" }, { diet: "keto" }, { city: "Paris" }, { address_label: "<b>" }, { lat: 28.6, lng: 77.2 }, { lat: 999, lng: 0 }])("rejects %j", async (bad) => {
    const { cookie } = await signUp(false);
    expect((await profile.PUT(req("/api/profile", "PUT", { ...mine, ...bad }, { cookie }))).status).toBe(400);
  });
});

describe("requests from other sites", () => {
  it("are refused even with a valid cookie", async () => {
    const { cookie } = await signUp();
    for (const origin of ["https://evil.example", "null", "http://localhost:3000.evil.example"]) {
      expect((await profile.PUT(req("/api/profile", "PUT", mine, { cookie, origin }))).status).toBe(401);
      expect((await chat.POST(req("/api/chat", "POST", { text: "yes", client_message_id: "12345678" }, { cookie, origin }))).status).toBe(401);
      expect((await cart.POST(req("/api/cart", "POST", { dish_id: "D0001", quantity: 1 }, { cookie, origin }))).status).toBe(401);
    }
    const noOrigin = req("/api/cart", "POST", { dish_id: "D0001", quantity: 1 }, { cookie });
    noOrigin.headers.delete("origin");
    expect((await cart.POST(noOrigin)).status).toBe(401);
  });
  it("are refused without a session", async () => {
    expect((await chat.GET(req("/api/chat"))).status).toBe(401);
    expect((await tokens.POST(req("/api/profile/token", "POST", {}))).status).toBe(401);
  });
});

describe("the whole journey over HTTP", () => {
  it("chats, orders, reloads and streams tracking, without leaking the address or confirmation", async () => {
    const { cookie } = await signUp();
    const first = await ask(cookie, "masala dosa");
    const id = first.events[0].conversationId as string;
    expect(first.events.find((e) => e.type === "preview").preview.address).toBe("Home, Bengaluru");
    const done = await ask(cookie, "yes", id);
    const order = done.events.find((e) => e.type === "order").order;
    expect(JSON.stringify([first, done])).not.toMatch(/Secret Lane|cnf_/);

    const reload = await (await chat.GET(req("/api/chat", "GET", undefined, { cookie }))).json();
    expect(reload).toMatchObject({ conversation_id: id, cart: { empty: true }, order: { order_id: order.order_id } });
    expect(reload.messages).toHaveLength(4);

    const abort = new AbortController();
    const stream = await orderStream.GET(new Request(`${SITE}/api/orders/${order.order_id}/stream`, { headers: { cookie }, signal: abort.signal }), { params: Promise.resolve({ id: order.order_id }) });
    const { value } = await stream.body!.getReader().read();
    abort.abort();
    expect(new TextDecoder().decode(value)).toContain('"status":"PLACED"');

    const stranger = await signUp();
    expect((await orderStream.GET(new Request(`${SITE}/x`, { headers: { cookie: stranger.cookie } }), { params: Promise.resolve({ id: order.order_id }) })).status).toBe(404);
    expect((await ask(stranger.cookie, "yes", id)).events.at(-1)).toMatchObject({ type: "error" });
  });
  it("an outside assistant has its own cart but sees the orders, and a new token turns off the old one", async () => {
    const { cookie } = await signUp();
    const make = async () => (await (await tokens.POST(req("/api/profile/token", "POST", {}, { cookie }))).json()).token as string;
    const { mcpClient } = await import("../helpers");
    const old = await make();
    const id = (await ask(cookie, "masala dosa")).events[0].conversationId as string;
    const fresh = await make();
    const assistant = await mcpClient(mcp.POST, fresh);
    expect((await assistant.call("view_cart")).data.empty).toBe(true);
    await ask(cookie, "yes", id);
    expect((await assistant.call("track_order")).data.status).toBe("PLACED");
    await assistant.call("add_to_cart", { dish_id: "D0001" });
    expect(JSON.stringify(await assistant.call("preview_order"))).not.toContain("Secret Lane");
    expect((await mcp.POST(req("/mcp", "POST", {}, { authorization: `Bearer ${old}` }))).status).toBe(401);
    await tokens.DELETE(req("/api/profile/token", "DELETE", undefined, { cookie }));
    expect((await mcp.POST(req("/mcp", "POST", {}, { authorization: `Bearer ${fresh}` }))).status).toBe(401);
  });
  it("deleting an account removes everything", async () => {
    const { email, cookie } = await signUp();
    await ask(cookie, "masala dosa");
    const [u] = await db.select().from(users).where(eq(users.email, email));
    await db.delete(users).where(eq(users.id, u!.id));
    expect(await db.$count(profiles, eq(profiles.userId, u!.id))).toBe(0);
    expect((await profile.GET(req("/api/profile", "GET", undefined, { cookie }))).status).toBe(401);
  });
});
