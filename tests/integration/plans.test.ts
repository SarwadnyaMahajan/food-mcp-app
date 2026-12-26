import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { chat } from "@/agent/chat";
import { readEaters } from "@/agent/eaters";
import type { ChatEvent } from "@/agent/genie";
import { parseCommand } from "@/agent/parse";
import { onlyTime, readTime } from "@/agent/when";
import { auditOrders } from "@/audit/audit";
import { saveAllergies } from "@/core/allergies";
import { savePerson } from "@/core/family";
import { cancelOrder, trackOrder } from "@/core/orders";
import { indian, whenLabel } from "@/core/schedule";
import { searchRestaurants } from "@/core/search";
import { answerTicket, deskTickets, openTicket, rateOrder } from "@/core/support";
import { loadTastes } from "@/core/tastes";
import type { Caller } from "@/core/tokens";
import type { Connection, Db } from "@/db/client";
import { messages, orders, people } from "@/db/schema";
import { createBreaker } from "@/server/breaker";
import { mcpClient, newUser, seededDb } from "../helpers";

let connection: Connection;
let db: Db;
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
const { POST } = await import("@/app/mcp/route");
const desk = await import("@/app/api/desk/route");
const care = await import("@/app/api/care/route");
beforeAll(async () => { connection = await seededDb(); db = connection.db; });
afterAll(() => connection.close());
afterEach(() => vi.unstubAllEnvs());

type Of<T extends ChatEvent["type"]> = Extract<ChatEvent, { type: T }>;
function talk(me: Caller) {
  let id: string | undefined;
  const say = async (text: string) => {
    const events: ChatEvent[] = [];
    id = await chat(db, me, { conversationId: id, text, clientMessageId: randomUUID() }, { providers: [], breaker: createBreaker(), mayUseModel: async () => true }, (e) => void (e.type !== "start" && events.push(e as ChatEvent)));
    const all = <T extends ChatEvent["type"]>(type: T) => events.filter((e): e is Of<T> => e.type === type);
    return { text: all("text").map((e) => e.text).join(" "), choices: all("choices")[0]?.choices, options: all("options").at(-1)?.dishes, order: all("order")[0]?.order, cart: all("cart").at(-1)?.cart, bill: all("preview").at(-1)?.preview };
  };
  return Object.assign(say, { id: () => id! });
}
const person = (more: object = {}) => newUser(db, { diet: "nonveg", budget: 5000, ...more });
/** 11:00 in India. */
const NOON = new Date("2026-12-26T05:30:00Z");

describe("reading a time", () => {
  it.each([
    ["send this at 8 pm", "today at 8:00 pm"], ["deliver it tomorrow at 1:30 pm", "tomorrow at 1:30 pm"], ["8 PM", "today at 8:00 pm"], ["raat 9 baje bhejna", "today at 9:00 pm"], ["kal dopahar 1 baje", "tomorrow at 1:00 pm"],
    ["at 8", "today at 8:00 pm"], ["schedule it for 20:15", "today at 8:15 pm"], ["yes, at 7 p.m.", "today at 7:00 pm"], ["shaam 6 baje", "today at 6:00 pm"], ["raat 1 baje", "tomorrow at 1:00 am"],
  ])("%s", (text, label) => {
    const t = readTime(text, NOON)!;
    expect(whenLabel(t.at, NOON)).toBe(label);
    expect(onlyTime(t.rest)).toBe(true);
  });
  it("keeps the food, and leaves amounts, limits and questions alone", () => {
    expect(readTime("masala dosa at 8 pm for 2", NOON)).toMatchObject({ rest: "masala dosa for 2" });
    for (const t of ["something under 300 in 30 minutes", "order for 8 people", "2 masala dosa", "dosa for 4", "are you open at 11 pm", "what did I order at 8 pm", "chicken 65", "dosa junction 7", "send it to office"]) expect(readTime(t, NOON), t).toBeNull();
  });
});

describe("orders for later", () => {
  it("shows the time on the bill, orders once, starts cooking only then, and can be cancelled meanwhile", async () => {
    const me = await person();
    const say = talk(me);
    await say("one masala dosa");
    const bill = await say("send it tomorrow at 1 pm");
    expect(bill.text).toMatch(/arriving tomorrow at 1:00 pm\. .*Shall I place it\?/);
    const done = await say("yes");
    expect(done.text).toMatch(/is placed\. .*arriving tomorrow at 1:00 pm/);
    const id = done.order!.order_id;
    const at = new Date(done.order!.deliver_at!);
    expect(indian(at).minutes).toBe(13 * 60);
    expect((await trackOrder(db, me, id, new Date(at.getTime() - 5 * 60_000)))).toMatchObject({ status: "PLACED", can_cancel: true });
    expect((await say("where is my order")).text).toMatch(/is planned\. It arrives tomorrow at 1:00 pm/);
    expect((await say("my order is late")).text).toMatch(/not late yet\. It should arrive tomorrow/);
    expect((await trackOrder(db, me, id, new Date(at.getTime() - 60_000))).status).toBe("OUT_FOR_DELIVERY");
    expect(await trackOrder(db, me, id, at)).toMatchObject({ status: "DELIVERED" });
    await expect(cancelOrder(db, me, id, at)).rejects.toMatchObject({ code: "NOT_CANCELLABLE" });
    expect((await say("a masala dosa")).bill?.deliver_at).toBeNull();
  });
  it("takes a time together with food or a plain yes, never orders at the wrong time, and refuses what cannot be", async () => {
    const say = talk(await person());
    expect((await say("a masala dosa tomorrow at 2 pm")).bill?.deliver_at).toBeTruthy();
    const moved = await say("yes, tomorrow at 7 pm");
    expect(moved.order).toBeUndefined();
    expect(moved.text).toMatch(/tomorrow at 7:00 pm\. .*Shall I/);
    expect((await say("tomorrow at 4 am")).text).toMatch(/is closed then\. It is open from .*another time/);
    expect((await say("send it now")).text).toMatch(/as soon as possible\. .*in about \d+ minutes/);
    expect((await say("schedule this order")).choices).toHaveLength(3);
  });
  it("cancels a planned order when a new allergy makes it unsafe, and only then", async () => {
    const me = await person();
    const say = talk(me);
    await say("paneer butter masala tomorrow at 1 pm");
    const { order } = await say("yes");
    expect(order).toBeTruthy();
    expect((await saveAllergies(db, me.userId, ["peanut"])).cancelled).toEqual([]);
    expect((await say("i am allergic to dairy")).text).toMatch(/I cancelled your planned order from/);
    expect(await trackOrder(db, me, order!.order_id)).toMatchObject({ status: "CANCELLED", cancel_reason: expect.stringMatching(/no longer fits/) });
    expect((await auditOrders(db)).clean).toBe(true);
  });
});

describe("family allergy cards", () => {
  it("reads who it is for, only from saved names", () => {
    expect(readEaters("a dosa for Mom", ["Mom", "Dad"])).toEqual({ names: ["Mom"], rest: "a dosa" });
    expect(readEaters("for me, my mom and dad", ["Mom", "Dad"])).toEqual({ names: ["Mom", "Dad"], rest: "" });
    expect(readEaters("mom ke liye biryani", ["Mom"])).toEqual({ names: ["Mom"], rest: "biryani" });
    expect(readEaters("just for me", [])).toEqual({ names: [], rest: "" });
    for (const t of ["for momos", "tell the chef it is for mom", "a dosa for my boss", "mom is allergic to egg"]) expect(readEaters(t, ["Mom"]), t).toBeNull();
  });
  it("adds their diet and allergies to the search, the cart and the order, and never drops the owner's own", async () => {
    const me = await person({ allergens: ["peanut"] });
    await savePerson(db, me.userId, { name: "Mom", diet: "veg", allergens: ["dairy"] });
    const say = talk(me);
    expect((await say("order for mom")).text).toMatch(/checked for you and Mom/);
    const some = await say("show me biryani");
    expect(some.options!.length).toBeGreaterThan(0);
    const bill = (await say("option 1")).bill!;
    expect(bill.for_people).toEqual(["Mom"]);
    const { order } = await say("yes");
    const [row] = await db.select().from(orders).where(eq(orders.id, order!.order_id));
    expect(row).toMatchObject({ diet: "veg", avoided: ["dairy", "peanut"], forPeople: ["Mom"] });
    expect((await say("just for me")).text).toMatch(/only for you/);
    // Something she must not eat is caught in a cart that was filled before.
    const later = talk(me);
    await later("butter chicken");
    expect((await later("this is for mom")).text).toMatch(/can no longer order for you/);
    expect((await auditOrders(db)).clean).toBe(true);
  });
  it("puts a relative's allergy on their card, not in the owner's profile, and a friend's on neither", async () => {
    const me = await person();
    const say = talk(me);
    expect((await say("my mom is allergic to peanuts")).text).toMatch(/on Mom's card now/);
    expect((await say("mom is allergic to egg")).text).toMatch(/on Mom's card/);
    await say("my friend is allergic to dairy");
    expect(await db.select().from(people).where(eq(people.userId, me.userId))).toMatchObject([{ name: "Mom", allergens: ["egg", "peanut"] }]);
    expect((await talk(me)("a dosa")).bill?.for_people).toEqual([]);
  });
  it("works for an outside assistant by name, and keeps other people's cards out of reach", async () => {
    const me = await person();
    const other = await person();
    await savePerson(db, me.userId, { name: "Dad", diet: "jain", allergens: [] });
    const { call } = await mcpClient(POST, me.token);
    expect((await call("view_cart")).data.saved_people).toEqual(["Dad"]);
    const found = (await call("search_restaurants", { query: "dosa", for_people: ["dad"] })).data.restaurants as { dishes: { id: string; jain_friendly: boolean }[] }[];
    expect(found.flatMap((r) => r.dishes).every((d) => d.jain_friendly)).toBe(true);
    const added = await call("add_to_cart", { dish_id: found[0]!.dishes[0]!.id, for_people: ["Dad"] });
    expect(added.data.for_people).toEqual(["Dad"]);
    expect((await call("preview_order", { deliver_at: "2020-01-01T10:00:00Z" })).data.error?.code).toBe("TIME_NOT_POSSIBLE");
    expect((await call("preview_order", { deliver_at: "8 pm" })).isError).toBe(true);
    const theirs = await mcpClient(POST, other.token);
    expect((await theirs.call("search_restaurants", { for_people: ["Dad"] })).data.error?.code).toBe("NOT_FOUND");
    await expect(savePerson(db, me.userId, { name: "Kid", allergens: ["sesame"] })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});

describe("the last order with changes", () => {
  it.each([
    ["same as last time but less spicy", { kind: "usual", last: true, change: "less spicy" }], ["repeat my last order without the naan", { last: true, change: "without the naan" }], ["my usual, but make it 2", { kind: "usual", change: "make it 2" }],
    ["my usual with extra raita", { change: "add extra raita" }], ["wahi order lekin kam teekha", { last: true, change: "kam teekha" }], ["same as last time", { kind: "usual", last: true }],
  ])("%s", (text, want) => expect(parseCommand(text)).toMatchObject(want));
  it("changes what was asked, shows one more bill, and says what it did not understand", async () => {
    const me = await person();
    const first = talk(me);
    await first("one butter chicken");
    const { order } = await first("yes");
    const old = order!.items[0]!;
    const twice = await talk(me)("same as last time but make it 2");
    expect(twice.bill?.items).toMatchObject([{ dish_id: old.dish_id, quantity: 2 }]);
    const milder = await talk(me)("same as last time but less spicy");
    expect(milder.text).toMatch(/last order from .*(I swapped|could not find anything less spicy)/);
    expect(milder.bill).toBeTruthy();
    const odd = await talk(me)("same as last time but purple");
    expect(odd.text).toMatch(/did not understand "purple"/);
    expect(odd.bill?.items).toMatchObject([{ dish_id: old.dish_id, quantity: 1 }]);
    expect((await talk(me)("same as last time, but tomorrow at 1 pm")).bill?.deliver_at).toBeTruthy();
  });
});

describe("ratings that matter", () => {
  it("shows a badly rated dish last, until a better rating", async () => {
    const me = await person();
    const say = talk(me);
    await say("one masala dosa");
    const { order } = await say("yes");
    await db.update(orders).set({ placedAt: new Date(Date.now() - 600_000) }).where(eq(orders.id, order!.order_id));
    const dish = order!.items[0]!.dish_id;
    const place = async () => {
      const r = await searchRestaurants(db, me.profile, { query: "masala dosa", tastes: await loadTastes(db, me.userId) });
      return r.restaurants.flatMap((x) => x.dishes).find((d) => d.id === dish)?.taste;
    };
    expect(await place()).toBeUndefined();
    expect((await say("1 star")).text).toMatch(/I will show this dish last from now on/);
    expect((await loadTastes(db, me.userId)).badDishes).toEqual([dish]);
    expect([undefined, "disliked"]).toContain(await place());
    expect((await talk(me)("one masala dosa")).bill?.items[0]!.dish_id).not.toBe(dish);
    await rateOrder(db, me, { stars: 5, orderId: order!.order_id });
    expect((await loadTastes(db, me.userId)).badDishes).toEqual([]);
  });
});

describe("the care desk", () => {
  const KEY = "a-long-care-desk-key-for-tests-only";
  const ask = (method: string, body?: unknown, cookie = "") => new Request("http://twiggy.test/api/desk", { method, headers: { host: "twiggy.test", origin: "http://twiggy.test", cookie, "x-forwarded-for": randomUUID() }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  it("does not exist without a key, and opens only with the right one", async () => {
    expect((await desk.GET(ask("GET"))).status).toBe(404);
    expect((await desk.POST(ask("POST", { key: "" }))).status).toBe(404);
    vi.stubEnv("CARE_DESK_KEY", KEY);
    expect((await desk.GET(ask("GET"))).status).toBe(401);
    expect((await desk.POST(ask("POST", { key: "wrong" }))).status).toBe(401);
    expect((await desk.GET(ask("GET", undefined, "twiggy_desk=9999999999999.abc"))).status).toBe(401);
    const cookie = (await desk.POST(ask("POST", { key: KEY }))).headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly.*SameSite=Strict/i);
    expect(cookie).not.toContain(KEY);
    expect((await desk.GET(ask("GET", undefined, cookie.split(";")[0]))).status).toBe(200);
    vi.stubEnv("CARE_DESK_KEY", `${KEY}-changed`);
    expect((await desk.GET(ask("GET", undefined, cookie.split(";")[0]))).status).toBe(401);
  });
  it("puts a person's answer in the customer's chat, and no model reads it", async () => {
    vi.stubEnv("CARE_DESK_KEY", KEY);
    const me = await person({ allergens: ["egg"] });
    const say = talk(me);
    await say("help: call 9876543210, the rider was rude");
    expect((await say("help: the rider was rude")).text).toMatch(/you will see it in this chat/);
    const seen = (await deskTickets(db)).find((t) => t.message.includes("rider"))!;
    expect(JSON.stringify(seen)).not.toMatch(/9876543210|egg|eval\.invalid/);
    const cookie = (await desk.POST(ask("POST", { key: KEY }))).headers.get("set-cookie")!.split(";")[0]!;
    expect((await desk.PUT(ask("PUT", { id: seen.id, reply: "Sorry! We talked to the rider." }))).status).toBe(401);
    expect((await desk.PUT(ask("PUT", { id: seen.id, reply: "Sorry! We talked to the rider." }, cookie))).status).toBe(200);
    expect(await db.select({ role: messages.role, text: messages.text }).from(messages).where(eq(messages.role, "care"))).toEqual([{ role: "care", text: "Sorry! We talked to the rider." }]);
    expect((await say("my tickets")).text).toMatch(/answered\. The latest answer: "Sorry! We talked to the rider\."/);
    // Telling it again opens the ticket again.
    const again = await openTicket(db, { ...me, chatId: say.id() }, { topic: "other", message: "still rude" });
    expect(again.status).toBe("open");
    await expect(answerTicket(db, "HELP-NOPE", "hi")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await care.GET(new Request(`http://twiggy.test/api/care?chat=${say.id()}`))).status).toBe(401);
  });
});
