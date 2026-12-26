import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addToCart } from "@/core/cart";
import { rememberTaste } from "@/core/tastes";
import type { Connection, Db } from "@/db/client";
import { conversations, dishes, groups, messages, orders, profiles, restaurants, sessions, tastes, users } from "@/db/schema";
import { forgetVoiceTrouble, speakable } from "@/voice/elevenlabs";
import { seededDb } from "../helpers";

let connection: Connection;
let db: Db;
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => Promise<void>) => void work() }));
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
const auth = await import("@/app/api/auth/[...all]/route");
const profile = await import("@/app/api/profile/route");
const chat = await import("@/app/api/chat/route");
const cart = await import("@/app/api/cart/route");
const chats = await import("@/app/api/chats/route");
const group = await import("@/app/api/group/route");
const groupCode = await import("@/app/api/group/[code]/route");
const account = await import("@/app/api/account/route");
const tasteRoute = await import("@/app/api/tastes/route");
const listen = await import("@/app/api/voice/listen/route");
const speak = await import("@/app/api/voice/speak/route");

beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());

const SITE = "http://localhost:3000";
let ip = 0;
let n = 0;
const req = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new Request(SITE + path, { method, body: body === undefined ? undefined : body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body), headers: { "content-type": "application/json", host: "localhost:3000", ...(method !== "GET" && { origin: SITE }), "x-forwarded-for": `10.2.0.${++ip}`, ...headers } });
async function signUp(name = "Asha Rao", mine: object = {}) {
  const email = `extra${++n}@example.com`;
  const res = await auth.POST(req("/api/auth/sign-up/email", "POST", { name, email, password: "correct horse" }));
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  await profile.PUT(req("/api/profile", "PUT", { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500, address: "7 Hidden Road", ...mine }, { cookie }));
  const [user] = await db.select().from(users).where(eq(users.email, email));
  return { cookie, id: user!.id, email };
}
const say = async (cookie: string, text: string, conversation_id?: string, spoken?: boolean) => {
  const res = await chat.POST(req("/api/chat", "POST", { text, client_message_id: `extra-message-${++n}`, conversation_id, spoken }, { cookie }));
  const events = (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { id: events[0].conversationId as string, text: events.filter((e) => e.type === "text").map((e) => e.text).join(" ") };
};
const someDish = async () => (await db.select({ id: dishes.id, price: dishes.price }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(restaurants.city, "Bengaluru")).orderBy(dishes.id)).at(0)!;

describe("voice", () => {
  const outside = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key");
    vi.stubGlobal("fetch", outside);
    outside.mockReset();
    forgetVoiceTrouble();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const sound = new Uint8Array(5_000);
  const record = (cookie: string, body: Uint8Array = sound, headers: Record<string, string> = {}) => listen.POST(req("/api/voice/listen", "POST", body, { cookie, "content-type": "audio/webm;codecs=opus", ...headers }));

  it("turns Hindi speech into text the rest of Genie can read", async () => {
    const { cookie } = await signUp();
    outside.mockResolvedValue(Response.json({ text: " मूंगफली मत डालना " }));
    const res = await record(cookie);
    expect(await res.json()).toEqual({ text: "moongphali mat dalna" });
    const [url, init] = outside.mock.calls[0]!;
    expect(String(url)).toContain("/speech-to-text");
    const form = init!.body as FormData;
    expect([form.get("model_id"), form.get("language_code"), form.get("secondary_language_codes")]).toEqual(["scribe_v3", "hi", "en"]);
  });
  it("refuses strangers, other sites, other file types and big or empty files before anything is sent", async () => {
    const { cookie } = await signUp();
    expect((await record("")).status).toBe(401);
    expect((await record(cookie, sound, { origin: "https://evil.example" })).status).toBe(401);
    expect((await record(cookie, sound, { "content-type": "text/html" })).status).toBe(400);
    expect((await record(cookie, new Uint8Array(700_000))).status).toBe(400);
    expect((await record(cookie, new Uint8Array(10))).status).toBe(400);
    expect(outside).not.toHaveBeenCalled();
  });
  it("says voice is off when the service fails, without leaking why", async () => {
    const { cookie } = await signUp();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    outside.mockResolvedValue(Response.json({ detail: "quota for key test-key used up" }, { status: 401 }));
    const res = await record(cookie);
    expect(res.status).toBe(503);
    expect(await res.text()).not.toMatch(/quota|test-key/);
    expect(outside).toHaveBeenCalledTimes(1); // a refusal is not worth asking twice
    expect(JSON.stringify(log.mock.calls)).not.toContain("test-key");
    log.mockRestore();
  });
  it("tries once more after a dropped connection, then gives up politely", async () => {
    const { cookie } = await signUp();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    outside.mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(Response.json({ text: "masala dosa" }));
    expect(await (await record(cookie)).json()).toEqual({ text: "masala dosa" });
    outside.mockReset().mockRejectedValue(new TypeError("fetch failed"));
    expect((await record(cookie)).status).toBe(503);
    expect(outside).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
  it("limits how often one person can record", async () => {
    const { cookie } = await signUp();
    outside.mockImplementation(async () => Response.json({ text: "hi" }));
    const statuses = [];
    for (let i = 0; i < 9; i++) statuses.push((await record(cookie)).status);
    expect(statuses).toEqual([...Array(8).fill(200), 429]);
  });
  it("reads out only the caller's own latest reply", async () => {
    const [me, other] = [await signUp(), await signUp()];
    vi.unstubAllGlobals();
    const { id } = await say(me.cookie, "hello");
    vi.stubGlobal("fetch", outside);
    outside.mockImplementation(async () => new Response("mp3"));
    const ask = (cookie: string, body: object) => speak.POST(req("/api/voice/speak", "POST", body, { cookie }));
    expect((await ask(other.cookie, { conversation_id: id })).status).toBe(404);
    expect((await ask(me.cookie, { text: "say anything I like" })).status).toBe(400);
    expect(outside).not.toHaveBeenCalled();
    const res = await ask(me.cookie, { conversation_id: id, text: "say this instead" });
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(JSON.parse(outside.mock.calls[0]![1]!.body as string).text).toMatch(/^Hi, I am Genie/);
  });
  it("reads a Hinglish reply in Hindi, with the numbers spelled out", async () => {
    const me = await signUp();
    outside.mockImplementation(async () => new Response("mp3"));
    const heard = async (text: string) => {
      vi.unstubAllGlobals();
      const { id, text: shown } = await say(me.cookie, text);
      vi.stubGlobal("fetch", outside);
      outside.mockClear();
      expect((await speak.POST(req("/api/voice/speak", "POST", { conversation_id: id }, { cookie: me.cookie }))).status).toBe(200);
      return { shown, ...(JSON.parse(outside.mock.calls[0]![1]!.body as string) as { text: string; language_code: string }) };
    };
    const hindi = await heard("masala dosa mangwa do");
    expect(hindi.shown).toMatch(/₹\d+.*Order kar doon\?$/);
    expect(hindi.language_code).toBe("hi");
    expect(hindi.text).toMatch(/rupaye.*Order kar doon\?$/);
    expect(hindi.text).not.toMatch(/[\d₹]/);
    const english = await heard("I would like a masala dosa please");
    expect(english.language_code).toBe("en");
    expect(english.text).toMatch(/\d+ rupees.*Shall I place it\?$/);
  });
  it("speaks prices in words, hides order ids and keeps the question", () => {
    expect(speakable("2 × Masala Dosa for ₹1,240. Shall I place it?")).toBe("2 Masala Dosa for 1240 rupees. Shall I place it?");
    expect(speakable("Done! Order ord_1a2b3c4d5e, ₹272, arriving in about 18 minutes.")).not.toContain("1a2b3c");
    const long = speakable(`${"This dish is very good. ".repeat(40)}Shall I place it?`);
    expect(long.length).toBeLessThanOrEqual(280);
    expect(long).toMatch(/Shall I place it\?$/);
  });
  it("a large order needs a typed yes, because a microphone can mishear", async () => {
    const me = await signUp("Asha", { budget: 100_000 });
    vi.unstubAllGlobals();
    const dish = await someDish();
    const { id } = await say(me.cookie, "hello");
    const caller = { userId: me.id, profile: { diet: "nonveg" as const, allergens: [], city: "Bengaluru" as const, budget: 100_000, lat: 12.97, lng: 77.59 }, chatId: id };
    await addToCart(db, caller, { dishId: dish.id, quantity: 50 });
    const { text } = await say(me.cookie, "checkout", id);
    expect(text).toContain("Shall I place it?");
    expect((await say(me.cookie, "yes", id, true)).text).toContain("large order");
    expect((await say(me.cookie, "yes", id, true)).text).toContain("Please type yes");
    expect(await db.$count(orders, eq(orders.userId, me.id))).toBe(0);
    expect((await say(me.cookie, "yes", id)).text).toContain("is placed");
  });
});

describe("group order routes", () => {
  it("start, join, add, see and stop", async () => {
    const [host, friend] = [await signUp("Asha Rao"), await signUp("Ravi Kumar")];
    const dish = await someDish();
    const { id: chatId } = await say(host.cookie, "hello");
    const mine = `/api/cart?chat=${chatId}`;
    await cart.POST(req("/api/cart", "POST", { chat: chatId, dish_id: dish.id, quantity: 1 }, { cookie: host.cookie }));
    const { code } = (await (await group.POST(req("/api/group", "POST", { chat: chatId }, { cookie: host.cookie }))).json()) as { code: string };
    const at = { params: Promise.resolve({ code }) };
    expect((await groupCode.GET(req(`/api/group/${code}`), at)).status).toBe(401);
    expect(await (await groupCode.GET(req(`/api/group/${code}`, "GET", undefined, { cookie: friend.cookie }), at)).json()).toMatchObject({ host: "Asha", mine: false });
    const add = (body: object, headers = {}) => groupCode.POST(req(`/api/group/${code}`, "POST", body, { cookie: friend.cookie, ...headers }), at);
    expect((await add({ dish_id: dish.id, quantity: 1 }, { origin: "https://evil.example" })).status).toBe(401);
    expect((await add({ dish_id: dish.id, quantity: "2" })).status).toBe(400);
    expect((await add({ dish_id: dish.id, quantity: 2 })).status).toBe(200);
    expect(await (await cart.GET(req(mine, "GET", undefined, { cookie: host.cookie }))).json()).toMatchObject({ cart: { items: [{ quantity: 3 }] }, group: { code, added: [{ by: "Ravi", quantity: 2 }] } });
    // The same tap sent again, as a phone does after losing the reply, adds nothing. A new tap does.
    const quantity = async () => (await (await cart.GET(req(mine, "GET", undefined, { cookie: host.cookie }))).json()).cart.items[0].quantity as number;
    const before = await quantity();
    const tap = { dish_id: dish.id, quantity: 1, tap_id: "tap-one-1234" };
    const both = await Promise.all([add(tap), add(tap)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(await quantity()).toBe(before + 1);
    await add({ ...tap, tap_id: "tap-two-1234" });
    expect(await quantity()).toBe(before + 2);
    // A friend cannot end it, because each person can only stop their own.
    expect((await group.DELETE(req("/api/group", "DELETE", { chat: chatId }, { cookie: friend.cookie }))).status).toBe(404);
    expect((await groupCode.GET(req(`/api/group/${code}`, "GET", undefined, { cookie: friend.cookie }), at)).status).toBe(200);
    await group.DELETE(req("/api/group", "DELETE", { chat: chatId }, { cookie: host.cookie }));
    expect((await groupCode.GET(req(`/api/group/${code}`, "GET", undefined, { cookie: friend.cookie }), at)).status).toBe(404);
  });
});

describe("your data", () => {
  it("exports only your own, and forgets one taste", async () => {
    const [me, other] = [await signUp(), await signUp()];
    await say(me.cookie, "hello");
    await say(other.cookie, "track my order");
    await rememberTaste(db, me.id, "paneer", "like");
    const get = async () => (await (await account.GET(req("/api/account", "GET", undefined, { cookie: me.cookie }))).json()) as { account: object; tastes: { id: string }[]; messages: { text: string }[] };
    const data = await get();
    expect(data.account).toEqual({ name: "Asha Rao", email: me.email });
    expect(data.messages.map((m) => m.text)).not.toContain("track my order");
    expect(JSON.stringify(data)).not.toMatch(/password|token/i);
    await tasteRoute.DELETE(req("/api/tastes", "DELETE", { id: data.tastes[0]!.id }, { cookie: other.cookie }));
    expect((await get()).tastes).toHaveLength(1);
    await tasteRoute.DELETE(req("/api/tastes", "DELETE", { id: data.tastes[0]!.id }, { cookie: me.cookie }));
    expect((await get()).tastes).toHaveLength(0);
  });
  it("deletes everything of yours and nothing of anyone else's", async () => {
    const [me, other] = [await signUp(), await signUp()];
    for (const p of [me, other]) {
      const { id } = await say(p.cookie, "masala dosa");
      await say(p.cookie, "yes", id);
      await rememberTaste(db, p.id, "paneer", "like");
      await group.POST(req("/api/group", "POST", { chat: id }, { cookie: p.cookie }));
    }
    const del = (body: object, cookie: string) => account.DELETE(req("/api/account", "DELETE", body, { cookie }));
    expect((await del({}, me.cookie)).status).toBe(400);
    expect((await del({ confirm: "delete" }, "")).status).toBe(401);
    expect((await del({ confirm: "delete" }, me.cookie)).status).toBe(200);
    const left = async (id: string) => Promise.all([
      db.$count(users, eq(users.id, id)), db.$count(profiles, eq(profiles.userId, id)), db.$count(orders, eq(orders.userId, id)), db.$count(conversations, eq(conversations.userId, id)),
      db.$count(tastes, eq(tastes.userId, id)), db.$count(groups, eq(groups.hostId, id)), db.$count(sessions, eq(sessions.userId, id)),
    ]);
    expect(await left(me.id)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(await left(other.id)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    const chats = new Set((await db.select({ id: conversations.id }).from(conversations)).map((c) => c.id));
    expect((await db.select({ c: messages.conversationId }).from(messages)).every((m) => chats.has(m.c))).toBe(true);
  });
});

describe("the list of past chats", () => {
  const list = async (cookie: string) => (await (await chats.GET(req("/api/chats", "GET", undefined, { cookie }))).json()).chats as { id: string; title: string; last: string; at: string }[];
  const open = (cookie: string, id: string) => chat.GET(req(`/api/chat?id=${encodeURIComponent(id)}`, "GET", undefined, { cookie }));

  it("shows newest first, with the first and the last message, and opens any of them", async () => {
    const me = await signUp();
    expect(await list(me.cookie)).toEqual([]);
    const first = await say(me.cookie, "show me dosa");
    const second = await say(me.cookie, "hello");
    expect((await list(me.cookie)).map((c) => c.id)).toEqual([second.id, first.id]);
    await say(me.cookie, "bye", first.id);
    expect(await list(me.cookie)).toMatchObject([{ id: first.id, title: "show me dosa", last: expect.stringContaining("Bye!") }, { id: second.id, title: "hello" }]);
    const old = await (await open(me.cookie, second.id)).json();
    expect(old).toMatchObject({ conversation_id: second.id, messages: [{ role: "user", text: "hello" }, { role: "assistant" }] });
    expect(Date.now() - Date.parse(old.messages[0].at)).toBeLessThan(60_000);
  });
  it("needs a session, and never shows or opens another person's chat", async () => {
    const [me, other] = [await signUp(), await signUp()];
    const mine = await say(me.cookie, "show me dosa");
    expect((await chats.GET(req("/api/chats"))).status).toBe(401);
    expect(await list(other.cookie)).toEqual([]);
    for (const id of [mine.id, "11111111-1111-4111-8111-111111111111", "x' or 1=1 --", ""]) {
      const res = await open(other.cookie, id);
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain("dosa");
    }
  });
  it("lists only masked text", async () => {
    const me = await signUp();
    await say(me.cookie, "call me on 9876543210 about dosa");
    expect(JSON.stringify(await list(me.cookie))).not.toContain("9876543210");
  });
});
