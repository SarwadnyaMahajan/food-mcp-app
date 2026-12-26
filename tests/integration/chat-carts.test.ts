import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chat } from "@/agent/chat";
import type { ChatEvent } from "@/agent/genie";
import { addToCart, viewCart } from "@/core/cart";
import { addToGroup, myGroup, startGroup, viewGroup } from "@/core/groups";
import { placeOrder, previewOrder } from "@/core/orders";
import type { Caller } from "@/core/tokens";
import type { Connection, Db } from "@/db/client";
import { cartItems, carts, conversations, dishes, orderItems, orders, restaurants } from "@/db/schema";
import { createBreaker } from "@/server/breaker";
import { newUser, seededDb } from "../helpers";

let connection: Connection;
let db: Db;
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
const signedIn = vi.hoisted(() => ({ as: "" }));
vi.mock("@/server/auth", () => ({ getAuth: async () => ({ api: { getSession: async () => ({ user: { id: signedIn.as, name: "Asha", email: "asha@example.org" }, session: {} }) } }) }));
beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());

/** One chat of this person. Another call starts a new chat. */
function newChat(user: Caller) {
  let id: string | undefined;
  const me = () => ({ ...user, chatId: id });
  return {
    me,
    id: () => id!,
    cart: () => viewCart(db, me()),
    say: async (text: string) => {
      const events: ChatEvent[] = [];
      id = await chat(db, user, { conversationId: id, text, clientMessageId: randomUUID() }, { providers: [], breaker: createBreaker(), mayUseModel: async () => true }, (e) => events.push(e as ChatEvent));
      return events.flatMap((e) => (e.type === "text" ? [e.text] : [])).join(" ");
    },
  };
}
/** Two dishes from two restaurants in Bengaluru that anyone may order. */
async function twoPlaces() {
  const rows = await db.select({ id: dishes.id, place: dishes.restaurantId, veg: dishes.vegType, allergens: dishes.allergens, derived: dishes.derivedAllergens }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(restaurants.city, "Bengaluru")).orderBy(dishes.id);
  const safe = rows.filter((d) => d.veg === "veg" && !d.allergens.length && !d.derived.length);
  const ok: string[] = [];
  const places = new Set<string>();
  const probe = await newUser(db);
  for (const d of safe) if (!places.has(d.place) && (await addToCart(db, probe, { dishId: d.id, replaceCart: true }).then(() => true, () => false))) { places.add(d.place); ok.push(d.id); if (ok.length === 2) break; }
  return ok as [string, string];
}

describe("every chat has its own order", () => {
  it("a new chat starts empty, and the old one keeps its dishes", async () => {
    const user = await newUser(db);
    const [a, b] = [newChat(user), newChat(user)];
    await a.say("masala dosa");
    const before = await a.cart();
    expect(before.items).toHaveLength(1);
    await b.say("hello");
    expect(await b.cart()).toMatchObject({ empty: true });
    // Another restaurant: in one shared cart this would have been a conflict.
    const [x, y] = await twoPlaces();
    const other = before.restaurant!.id === (await db.select().from(dishes).where(eq(dishes.id, x)))[0]!.restaurantId ? y : x;
    await addToCart(db, b.me(), { dishId: other });
    expect((await b.cart()).items.map((i) => i.dish_id)).toEqual([other]);
    expect(await a.cart()).toEqual(before);
    await b.say("checkout");
    expect(await b.say("yes")).toContain("is placed");
    const [order] = await db.select().from(orders).where(eq(orders.userId, user.userId));
    expect((await db.select().from(orderItems).where(eq(orderItems.orderId, order!.id))).map((i) => i.dishId)).toEqual([other]);
    expect((await b.cart()).empty).toBe(true);
    // The old chat still waits for its own yes, for its own dishes.
    expect(await a.cart()).toEqual(before);
    expect(await a.say("yes")).toContain("is placed");
    expect(await db.$count(orders, eq(orders.userId, user.userId))).toBe(2);
  });
  it("a yes counts only in the chat that showed the bill", async () => {
    const user = await newUser(db);
    const [a, b] = [newChat(user), newChat(user)];
    await a.say("masala dosa");
    expect(await b.say("yes")).not.toContain("is placed");
    const { confirmation_id } = await previewOrder(db, a.me());
    // The same dish in the other two carts, so only the cart itself can make the difference.
    const dishId = (await a.cart()).items[0]!.dish_id;
    for (const elsewhere of [b.me(), user as Caller]) {
      await addToCart(db, elsewhere, { dishId });
      await expect(placeOrder(db, elsewhere, confirmation_id)).rejects.toMatchObject({ code: "CONFIRMATION_INVALID" });
    }
    expect(await db.$count(orders, eq(orders.userId, user.userId))).toBe(0);
    expect((await placeOrder(db, a.me(), confirmation_id)).status).toBe("PLACED");
  });
  it("an allergy said in one chat holds there, and one in the profile holds everywhere", async () => {
    const user = await newUser(db, { allergens: ["peanut"] });
    const [a, b] = [newChat(user), newChat(user)];
    await a.say("no dairy please, something veg");
    await b.say("hello");
    expect((await a.cart()).exclude_allergens).toEqual(["dairy"]);
    expect((await b.cart()).exclude_allergens).toEqual([]);
    const nutty = (await db.select().from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(restaurants.city, "Bengaluru"))).find((r) => r.restaurants.isOpen && r.dishes.allergens.includes("peanut"))!;
    for (const c of [a, b]) await expect(addToCart(db, c.me(), { dishId: nutty.dishes.id, replaceCart: true })).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });
  });
  it("someone else's chat id opens nothing and changes nothing", async () => {
    const [owner, thief] = [await newUser(db), await newUser(db)];
    const a = newChat(owner);
    await a.say("masala dosa");
    const before = await a.cart();
    const posing: Caller = { ...thief, chatId: a.id() };
    expect((await viewCart(db, posing)).empty).toBe(true);
    await expect(addToCart(db, posing, { dishId: "D0001" })).rejects.toThrow();
    await expect(previewOrder(db, posing)).rejects.toThrow();
    expect(await a.cart()).toEqual(before);
  });
  it("deleting a chat deletes its cart", async () => {
    const user = await newUser(db);
    const a = newChat(user);
    await a.say("masala dosa");
    await db.delete(conversations).where(eq(conversations.id, a.id()));
    expect(await db.$count(carts, eq(carts.id, a.id()))).toBe(0);
    expect(await db.$count(cartItems, eq(cartItems.cartId, a.id()))).toBe(0);
  });
});

describe("a group order belongs to one chat", () => {
  it("friends add to that chat only, and an order in another chat does not end it", async () => {
    const [host, friend] = [await newUser(db), { ...(await newUser(db)), name: "Ravi" }];
    const [x, y] = await twoPlaces();
    const [a, b] = [newChat(host), newChat(host)];
    await a.say("hello");
    await b.say("hello");
    await addToCart(db, a.me(), { dishId: x });
    await addToCart(db, b.me(), { dishId: y });
    const { code } = await startGroup(db, a.me());
    expect(await myGroup(db, b.me())).toBeNull();
    const second = await startGroup(db, b.me());
    await placeOrder(db, b.me(), (await previewOrder(db, b.me())).confirmation_id);
    await expect(viewGroup(db, friend, second.code)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await addToGroup(db, friend, code, x, 2);
    expect((await a.cart()).items.map((i) => [i.dish_id, i.quantity])).toEqual([[x, 3]]);
    expect((await b.cart()).empty).toBe(true);
    await placeOrder(db, a.me(), (await previewOrder(db, a.me())).confirmation_id);
    await expect(viewGroup(db, friend, code)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("over HTTP", () => {
  const req = (path: string, method = "GET", body?: unknown) =>
    new Request(`http://localhost:3000${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000" } });

  it("the cart and group routes need a chat of your own", async () => {
    const [cart, group, chats] = [await import("@/app/api/cart/route"), await import("@/app/api/group/route"), await import("@/app/api/chat/route")];
    const [owner, stranger] = [await newUser(db), await newUser(db)];
    const [a, b] = [newChat(owner), newChat(owner)];
    await a.say("masala dosa");
    await b.say("hello");
    signedIn.as = owner.userId;
    const json = async (r: Promise<Response>) => (await r).json();
    expect((await json(cart.GET(req(`/api/cart?chat=${a.id()}`)))).cart.items).toHaveLength(1);
    expect((await json(cart.GET(req(`/api/cart?chat=${b.id()}`)))).cart.empty).toBe(true);
    expect((await json(chats.GET(req(`/api/chat?id=${a.id()}`)))).cart.items).toHaveLength(1);
    expect((await json(chats.GET(req("/api/chat")))).cart.empty).toBe(true); // the latest chat
    signedIn.as = stranger.userId;
    expect(await json(chats.GET(req("/api/chat")))).toMatchObject({ conversation_id: null, cart: null, group: null });
    for (const id of [a.id(), randomUUID(), "", "' or 1=1 --"]) {
      expect((await cart.GET(req(`/api/cart?chat=${encodeURIComponent(id)}`))).status).toBe(404);
      expect((await cart.POST(req("/api/cart", "POST", { chat: id, dish_id: "D0001", quantity: 1 }))).status).toBe(404);
      expect((await group.POST(req("/api/group", "POST", { chat: id }))).status).toBe(404);
      expect((await group.DELETE(req("/api/group", "DELETE", { chat: id }))).status).toBe(404);
    }
    expect((await cart.GET(req("/api/cart"))).status).toBe(404);
    expect((await a.cart()).items).toHaveLength(1);
    expect(await db.$count(carts, eq(carts.userId, stranger.userId))).toBe(0);
  });
});

it("the update moves each old cart to the person's latest chat, and leaves the old tables for a rollback", async () => {
  const pg = new PGlite();
  const files = readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort();
  const run = async (f: string) => { for (const s of readFileSync(`drizzle/${f}`, "utf8").split("--> statement-breakpoint")) if (s.trim()) await pg.exec(s); };
  for (const f of files.filter((f) => f < "0006")) await run(f);
  await pg.exec(`
    insert into restaurants values ('R1','R','Pune','x','x',0,0,4,'x',true,1);
    insert into dishes values ('D1','R1','Dosa','veg',true,1,'{}','{}',true,100,10,4);
    insert into users (id, name, email) values ('chats','a','a@x'), ('assistant','b','b@x'), ('nothing','c','c@x');
    insert into conversations (id, user_id, state, last_active_at) values ('old','chats','{}','2026-01-01'), ('new','chats','{}','2026-02-01');
    insert into carts (user_id, version, exclude_allergens) values ('chats', 7, '{soy}'), ('assistant', 2, '{}');
    insert into cart_items (user_id, dish_id, quantity) values ('chats','D1',3), ('assistant','D1',1);
    insert into confirmations (id_hash, user_id, cart_version, snapshot, total, stage, expires_at) values ('h','chats',7,'{}',300,1,now());
    insert into groups (code, host_id, expires_at) values ('g','chats',now());`);
  await run(files.find((f) => f.startsWith("0006"))!);
  const rows = async (q: string) => (await pg.query(q)).rows;
  expect(await rows("select id, user_id, conversation_id, version, exclude_allergens from chat_carts order by id")).toEqual([
    { id: "assistant", user_id: "assistant", conversation_id: null, version: 2, exclude_allergens: [] },
    { id: "new", user_id: "chats", conversation_id: "new", version: 7, exclude_allergens: ["soy"] },
  ]);
  expect(await rows("select cart_id, quantity from chat_cart_items order by 1")).toEqual([{ cart_id: "assistant", quantity: 1 }, { cart_id: "new", quantity: 3 }]);
  expect(await rows("select (select cart_id from confirmations) c, (select cart_id from groups) g, (select count(*)::int from cart_items) kept")).toEqual([{ c: "new", g: "new", kept: 2 }]);
  await pg.close();
});
