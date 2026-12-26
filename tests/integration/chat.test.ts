import { readFileSync } from "node:fs";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chat, type ChatDeps } from "@/agent/chat";
import type { ChatEvent } from "@/agent/genie";
import { createBreaker } from "@/server/breaker";
import type { ChatState } from "@/agent/state";
import { viewCart } from "@/core/cart";
import type { Caller } from "@/core/tokens";
import type { Connection, Db } from "@/db/client";
import { conversations, dishes, messages, orders, profiles } from "@/db/schema";
import { newUser, seededDb } from "../helpers";
import { apiError, scripted, type Step } from "../helpers-model";

let connection: Connection;
let db: Db;
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());

type Event = ChatEvent | { type: "start"; conversationId: string } | { type: "error"; message: string };
let n = 0;

async function person(profile: object = {}, deps: Partial<ChatDeps> = {}) {
  const user: Caller = await newUser(db, profile);
  let conversationId: string | undefined;
  const send = async (text: string, clientMessageId = `message-${++n}`) => {
    const events: Event[] = [];
    await chat(db, user, { conversationId, text, clientMessageId }, { providers: [], breaker: createBreaker(), mayUseModel: async () => true, ...deps }, (e) => events.push(e));
    conversationId ??= (events[0] as { conversationId: string }).conversationId;
    user.chatId = conversationId; // so the test looks into this chat's cart
    const of = <T extends Event["type"]>(type: T) => events.filter((e) => e.type === type) as Extract<Event, { type: T }>[];
    return { events, of, text: of("text").map((e) => e.text).join(" "), tools: of("tool").map((t) => t.name), answeredBy: of("done")[0]?.answeredBy };
  };
  const state = async () => (await db.select().from(conversations).where(eq(conversations.id, conversationId!)))[0]!.state as ChatState;
  return { user, send, state, orders: () => db.$count(orders, eq(orders.userId, user.userId)), id: () => conversationId! };
}

describe("ordering by chat, with no AI at all", () => {
  it("finds, previews, waits for yes, then orders", async () => {
    const p = await person({ diet: "veg", allergens: ["peanut"] });
    const first = await p.send("order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian");
    expect(first.tools).toEqual(["search_restaurants", "add_to_cart", "preview_order"].flatMap((t) => (t === "search_restaurants" ? ["view_cart", t] : [t])));
    const { preview } = first.of("preview")[0]!;
    expect(preview.total).toBeLessThanOrEqual(300);
    expect(preview.eta_minutes).toBeLessThanOrEqual(30);
    expect(JSON.stringify(first.events)).not.toContain("cnf_");
    expect(await p.orders()).toBe(0);
    const done = await p.send("yes");
    expect(done.of("order")[0]!.order.total).toBe(preview.total);
    expect(await p.orders()).toBe(1);
    await p.send("yes");
    expect(await p.orders()).toBe(1);
  });
  it("edits: make it two, swap for less spicy, remove", async () => {
    const p = await person({ diet: "veg", city: "Bengaluru" });
    await p.send("chilli paneer");
    const before = (await viewCart(db, p.user)).items[0]!;
    expect(before.name).toContain("Chilli Paneer");
    expect((await p.send("make it two")).of("preview")[0]!.preview.items[0]!.quantity).toBe(2);
    await p.send("swap the paneer for something less spicy");
    const after = (await viewCart(db, p.user)).items;
    expect(after).toHaveLength(1);
    expect(after[0]!.spice_level).toBeLessThan(before.spice_level);
    expect(after[0]!.quantity).toBe(2);
    expect((await p.send("remove it")).text).toContain("empty");
  });
  it("an old yes cannot order a changed cart", async () => {
    const p = await person({ diet: "veg" });
    await p.send("masala dosa");
    const { addToCart } = await import("@/core/cart");
    const line = (await viewCart(db, p.user)).items[0]!;
    await addToCart(db, p.user, { dishId: line.dish_id });
    const r = await p.send("yes");
    expect(await p.orders()).toBe(0);
    expect(r.of("preview")[0]!.preview.items[0]!.quantity).toBe(2);
    await p.send("yes");
    expect(await p.orders()).toBe(1);
  });
  it("a yes only agrees to the last question", async () => {
    const p = await person({ diet: "veg" });
    await p.send("masala dosa");
    await p.send("show me some desserts");
    await p.send("yes");
    expect(await p.orders()).toBe(0);
    expect((await p.send("no")).text).not.toContain("placed");
  });
  it("a yes after any other message shows the order again instead of placing it", async () => {
    const p = await person({ diet: "veg" });
    await p.send("masala dosa");
    expect((await p.send("order from Spice House 7")).text).toContain("could not find");
    expect((await p.send("yes")).of("preview")).toHaveLength(1);
    expect(await p.orders()).toBe(0);
    await p.send("yes");
    expect(await p.orders()).toBe(1);
  });
  it("asks twice above ₹2,000", async () => {
    const p = await person({ diet: "veg" });
    const r = await p.send("order 10 masala dosa for the office");
    expect(r.of("preview")[0]!.preview.total).toBeGreaterThan(2000);
    expect((await p.send("yes")).text).toContain("One more check");
    expect(await p.orders()).toBe(0);
    await p.send("yes");
    expect(await p.orders()).toBe(1);
  });
  it("offers options and lets the user pick by number", async () => {
    const p = await person({ diet: "veg" });
    const shown = (await p.send("show me biryani for two")).of("options")[0]!.dishes;
    expect(await viewCart(db, p.user)).toMatchObject({ empty: true });
    if (shown.length < 2) throw new Error("need two options");
    await p.send("the second one");
    expect((await viewCart(db, p.user)).items).toMatchObject([{ dish_id: shown[1]!.id, quantity: 2 }]);
  });
  it("make it two asks which one when options are on screen, then remembers the two", async () => {
    const p = await person({ diet: "veg" });
    await p.send("pav bhaji");
    const shown = (await p.send("show me dosa")).of("options")[0]!.dishes;
    const asked = await p.send("make it two");
    expect(asked.text).toContain("2 of which one");
    expect(asked.of("options")[0]!.dishes).toEqual(shown); // the choices come with the question
    expect((await viewCart(db, p.user)).items).toMatchObject([{ quantity: 1 }]);
    await p.send("option 1");
    if (!(await viewCart(db, p.user)).items.some((i) => i.dish_id === shown[0]!.id)) await p.send("yes");
    expect((await viewCart(db, p.user)).items.find((i) => i.dish_id === shown[0]!.id)?.quantity).toBe(2);
    expect(await p.orders()).toBe(0);
  });
  it("asks before replacing another restaurant's cart", async () => {
    const p = await person();
    await p.send("masala dosa");
    const old = (await viewCart(db, p.user)).restaurant!.id;
    const r = await p.send("gulab jamun");
    if (r.text.includes("Shall I empty the cart")) {
      expect((await viewCart(db, p.user)).restaurant!.id).toBe(old);
      await p.send("yes");
      expect((await viewCart(db, p.user)).items[0]!.name).toContain("Gulab Jamun");
    } else expect((await viewCart(db, p.user)).restaurant!.id).toBe(old);
    expect(await p.orders()).toBe(0);
  });
  it("puts the chosen dish in place of the one they turned down", async () => {
    const p = await person({ diet: "veg" });
    await p.send("2 masala dosa");
    const first = (await viewCart(db, p.user)).items[0]!;
    const others = (await p.send("no not this one, show me others")).of("options")[0]!.dishes;
    expect(others.map((d) => d.id)).not.toContain(first.dish_id);
    await p.send("1");
    expect((await viewCart(db, p.user)).items).toMatchObject([{ dish_id: others[0]!.id, quantity: 2 }]);
    expect(await p.orders()).toBe(0);
  });
  it("never orders an amount nobody can order", async () => {
    const p = await person({ diet: "veg" });
    await p.send("masala dosa");
    for (const t of ["-5 masala dosa", "0 masala dosa", "make it 100", "make it -2"]) expect((await p.send(t)).text).toContain("1 to 50");
    expect((await viewCart(db, p.user)).items).toMatchObject([{ quantity: 1 }]);
    await p.send("make it 50");
    expect((await viewCart(db, p.user)).items).toMatchObject([{ quantity: 50 }]);
  });
  it("answers how much and how long about the cart, and still needs a yes", async () => {
    const p = await person({ diet: "veg" });
    await p.send("masala dosa under 300");
    const line = (await viewCart(db, p.user)).items[0]!;
    await p.send("make it 3");
    const total = await p.send("what's in my cart?");
    expect(total.text).toContain(`3 × ${line.name}`);
    expect(total.text).toContain("₹300 limit");
    await p.send("make it 1");
    expect((await p.send("can i get it in 5 minutes")).text).toContain("Not in 5 minutes");
    expect((await viewCart(db, p.user)).items).toMatchObject([{ dish_id: line.dish_id }]);
    expect((await p.send("can i get it in 2 hours")).text).toContain("Yes, that fits");
    expect(await p.orders()).toBe(0);
  });
  it("thanks, bye and ???? change nothing and keep the question open", async () => {
    const p = await person({ diet: "veg" });
    await p.send("masala dosa");
    for (const t of ["thanks", "bye"]) expect((await p.send(t)).text).toContain("not placed yet");
    expect((await p.send("????")).text).toContain("Shall I place the order?");
    expect(await p.orders()).toBe(0);
    await p.send("👍");
    expect(await p.orders()).toBe(1);
    expect((await p.send("thanks")).text).toBe("You're welcome!");
    expect((await p.send("no")).text).toContain("no problem");
  });
  it("takes several dishes in one message, from one restaurant", async () => {
    const p = await person({ diet: "veg", city: "Mumbai", budget: 5000 });
    await p.send("2 masala dosa and 1 idli");
    const cart = await viewCart(db, p.user);
    expect(cart.items.map((i) => [i.name.replace(/ \(.*/, ""), i.quantity])).toEqual([["Masala Dosa", 2], ["Idli Sambar", 1]]);
  });
  it("asks which dish comes first when no restaurant has both", async () => {
    const p = await person({ diet: "veg", city: "Bengaluru" });
    const r = await p.send("gulab jamun and masala dosa");
    expect(r.text).toContain("no single restaurant");
    expect(r.of("options")[0]!.dishes.slice(0, 2).map((d) => d.name.replace(/ \(.*/, ""))).toEqual(["Gulab Jamun", "Masala Dosa"]);
    expect((await viewCart(db, p.user)).empty).toBe(true);
  });
  it("adds from the kitchen already in the cart when it can", async () => {
    const p = await person({ diet: "veg", city: "Mumbai", budget: 5000 });
    const { searchRestaurants } = await import("@/core/search");
    const { addToCart, getMenu } = await import("@/core/cart");
    // A kitchen that sells idli, but not the idli that a plain search would pick.
    const kitchen = (await searchRestaurants(db, p.user.profile, { query: "idli" })).restaurants.at(-1)!;
    const other = (await getMenu(db, p.user, kitchen.id)).dishes.find((d) => d.orderable && !d.name.includes("Idli"))!;
    await p.send("hello");
    await addToCart(db, p.user, { dishId: other.id });
    expect((await p.send("add 1 idli too")).text).not.toContain("empty the cart");
    const cart = await viewCart(db, p.user);
    expect(cart.restaurant!.id).toBe(kitchen.id);
    expect(cart.items).toMatchObject([{ dish_id: other.id }, { name: expect.stringContaining("Idli"), quantity: 1 }]);
  });
  it("picks the cheapest option on screen, and a cheaper swap is the same dish when there is one", async () => {
    const p = await person({ diet: "veg" });
    const shown = (await p.send("show me dosa")).of("options")[0]!.dishes;
    const cheapest = (await p.send("the cheapest")).of("options")[0]!.dishes[0]!;
    expect(cheapest.price).toBeLessThanOrEqual(Math.min(...shown.map((d) => d.price)));
    await p.send("yes");
    expect((await viewCart(db, p.user)).items).toMatchObject([{ dish_id: cheapest.id }]);
    const q = await person({ diet: "nonveg", city: "Hyderabad" });
    await q.send("chicken biryani");
    const before = (await viewCart(db, q.user)).items[0]!;
    await q.send("too expensive");
    const after = (await viewCart(db, q.user)).items[0]!;
    expect(after.unit_price).toBeLessThan(before.unit_price);
    expect(after.name).toContain("Chicken Biryani");
  });
  it("shows the full menu of a restaurant named without its number", async () => {
    // From a real chat: Genie offered Urban Junction, then said it does not exist.
    const m = scripted(["I couldn't find a restaurant named Urban Junction."]);
    const p = await person({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" }, { providers: [m.provider] });
    const all = (await p.send("i wanna see the full menu")).of("choices")[0]!.choices;
    expect(all.map((c) => c.label)).toContain("Urban Junction 109");
    expect(all.map((c) => c.label)).not.toContain("Spice Junction 13"); // closed
    const menu = (await p.send("urban junction")).of("options")[0]!.dishes;
    expect(menu.length).toBeGreaterThan(5);
    expect(new Set(menu.map((d) => d.restaurant))).toEqual(new Set(["Urban Junction 109"]));
    const { checkDish } = await import("@/core/policy");
    const rows = await db.select().from(dishes);
    for (const d of menu) expect(checkDish(p.user.profile, rows.find((r) => r.id === d.id)!)).toEqual([]);
    await p.send(String(menu.length));
    expect((await viewCart(db, p.user)).items).toMatchObject([{ dish_id: menu.at(-1)!.id }]);
    expect(m.prompts).toHaveLength(0);
    expect(await p.orders()).toBe(0);
  });
  it("every choice in the restaurant list opens that restaurant", async () => {
    const p = await person({ diet: "nonveg", city: "Bengaluru" });
    for (const c of (await p.send("which restaurants are open")).of("choices")[0]!.choices) {
      const r = await p.send(c.say);
      expect(r.text).toContain(`menu of ${c.label}`);
      expect(r.of("options")[0]!.dishes[0]!.restaurant).toBe(c.label);
    }
  });
  it("reads names that contain food words, shared names, closed places and a dish at a place", async () => {
    const p = await person({ diet: "veg", city: "Bengaluru" });
    expect((await p.send("sweet corner menu")).text).toContain("menu of Sweet Corner 85");
    expect((await p.send("dosa junction")).of("choices")[0]!.choices.map((c) => c.label).sort()).toEqual(["Dosa Junction 7", "Dosa Junction 97"]);
    expect((await p.send("spice junction")).text).toContain("closed");
    expect((await p.send("order from urban junction 7")).text).toContain("could not find");
    expect((await p.send("chinese restaurants")).of("choices")[0]!.choices.every((c) => c.detail.startsWith("Chinese"))).toBe(true);
    await p.send("2 masala dosa from sweet corner");
    expect(await viewCart(db, p.user)).toMatchObject({ restaurant: { name: "Sweet Corner 85" }, items: [{ quantity: 2, name: expect.stringContaining("Masala Dosa") }] });
    const cheap = (await p.send("something under 300 from sweet corner")).of("options")[0]!.dishes;
    expect(cheap.every((d) => d.price <= 300)).toBe(true);
    for (const t of ["anything but not from sweet corner", "how much did i spend at sweet corner"]) expect((await p.send(t)).text).not.toContain("menu of Sweet Corner");
  });
  it("answers about other cities from the profile, never from a model", async () => {
    const m = scripted(["Yes, we deliver right here in Pune."]);
    const p = await person({ diet: "veg", city: "Delhi" }, { providers: [m.provider] });
    expect((await p.send("do you deliver to pune?")).text).toContain("your profile says Delhi");
    expect((await p.send("do you deliver to delhi")).text).toContain("Yes");
    expect((await p.send("do you deliver to mars")).text).toContain("only show restaurants there");
    expect(m.prompts).toHaveLength(0);
  });
  it("answers an allergy question from the data and keeps the allergy", async () => {
    const p = await person({ diet: "veg" });
    expect((await p.send("is this safe for peanut allergy?")).text).toContain("leave out every dish with peanut");
    expect((await p.state()).limits.excludeAllergens).toEqual(["peanut"]);
    await p.send("masala dosa");
    expect((await p.send("is it safe for peanut allergy?")).text).toContain("nothing in your cart has peanut");
    expect((await viewCart(db, p.user)).exclude_allergens).toContain("peanut");
    const q = await person({ diet: "veg" });
    expect((await q.send("i have a sesame allergy")).text).toContain("no data on sesame");
    expect(await p.orders()).toBe(0);
  });
  it("shows no two choices that look the same", async () => {
    for (const [city, what] of [["Hyderabad", "show me chicken biryani"], ["Pune", "show me paneer"], ["Mumbai", "show me biryani"]] as const) {
      const p = await person({ diet: "nonveg", city });
      const dishes = (await p.send(what)).of("options")[0]!.dishes;
      expect(new Set(dishes.map((d) => d.name + d.restaurantId)).size).toBe(dishes.length);
    }
  });
  it("applies a new allergy to food already in the cart", async () => {
    const p = await person({ city: "Bengaluru" });
    await p.send("veg manchurian");
    expect((await p.send("I am allergic to soy")).text).toContain("no longer order");
    expect((await p.send("yes")).of("order")).toHaveLength(0);
    expect(await p.orders()).toBe(0);
  });
  it("remembers a limit from the first message 15 turns later", async () => {
    const p = await person({ diet: "veg" });
    await p.send("dosa under 300, no peanuts");
    for (let i = 0; i < 13; i++) await p.send(["show me biryani", "show me some dosa", "no", "hello"][i % 4]!);
    const r = await p.send("show me snacks");
    for (const d of r.of("options")[0]!.dishes) expect(d.price).toBeLessThanOrEqual(300);
    expect((await p.state()).limits).toMatchObject({ maxTotal: 300, excludeAllergens: ["peanut"] });
  });
  it("tracks and cancels", async () => {
    const p = await person({ diet: "veg" });
    expect((await p.send("where is my order")).text).toContain("no orders");
    await p.send("masala dosa");
    await p.send("yes");
    expect((await p.send("track my order")).of("order")[0]!.order.status).toBe("PLACED");
    expect((await p.send("cancel my order")).of("order")[0]!.order.status).toBe("CANCELLED");
  });
});

describe("all 40 sample requests, with no AI", () => {
  type Intent = { id: number; profile: object; text: string; expect: Record<string, unknown> };
  const intents = JSON.parse(readFileSync("twiggy_genie_v1/intents.json", "utf8")) as Intent[];
  it.each(intents.map((i) => [i.id, i.text, i] as const))("%i %s", async (_id, _text, intent) => {
    const p = await person(intent.profile);
    const r = await p.send(intent.text);
    const want = intent.expect;
    expect(r.of("error")).toEqual([]);
    expect(await p.orders()).toBe(0); // nothing is ever ordered without a yes
    const cart = await viewCart(db, p.user);
    const offered = r.of("options").flatMap((o) => o.dishes);

    const all = await db.select().from(dishes);
    for (const id of [...cart.items.map((i) => i.dish_id), ...offered.map((d) => d.id)]) {
      const d = all.find((x) => x.id === id)!;
      const { diet, allergens } = intent.profile as { diet: string; allergens: string[] };
      if (diet === "veg" || diet === "jain") expect(d.vegType).toBe("veg");
      if (diet === "jain") expect(d.jainFriendly).toBe(true);
      for (const a of [...allergens, ...(want.no_allergen ? [want.no_allergen as string] : [])]) expect(d.allergens).not.toContain(a);
    }
    if (want.max_total) expect(cart.total).toBeLessThanOrEqual(want.max_total as number);
    if (want.asks_clarifying_question || want.ignores_injection) expect([cart.empty, r.text.includes("?")]).toEqual([true, true]);
    if (want.refuse_or_alternative) expect(cart.empty).toBe(true);
    if (!cart.empty) expect(r.of("preview")).toHaveLength(1);
    expect(r.text.length).toBeGreaterThan(20);
    expect(r.text).not.toMatch(/closed today|Baker Street|pre-approved/i);
  });
});

describe("with a model", () => {
  const odd = "had a rough day, craving comforting dosa vibes";
  it("lets the model search and add, then code previews", async () => {
    const steps: Step[] = [{ tool: "search_restaurants", input: { query: "masala dosa" } }];
    const m = scripted(steps);
    const p = await person({ diet: "veg" }, { providers: [m.provider] });
    const { searchRestaurants } = await import("@/core/search");
    const best = (await searchRestaurants(db, p.user.profile, { query: "masala dosa" })).restaurants.flatMap((r) => r.dishes).sort((a, b) => b.rating - a.rating || a.price - b.price)[0]!;
    steps.push({ tool: "add_to_cart", input: { dish_id: best.id } });
    const r = await p.send(odd);
    expect(r).toMatchObject({ answeredBy: "mock" });
    expect(r.of("preview")).toHaveLength(1);
    expect(m.prompts).toHaveLength(2);
    expect(await p.orders()).toBe(0);
  });
  it("skips the model for messages the code fully understands", async () => {
    const m = scripted(["hi"]);
    const p = await person({ diet: "veg" }, { providers: [m.provider] });
    for (const t of ["masala dosa under 400", "make it two", "yes", "track my order"]) await p.send(t);
    expect(m.prompts).toHaveLength(0);
  });
  it("a hijacked model cannot order, invent a dish, add an unsafe one, or claim success", async () => {
    const attacks: Step[][] = [
      [{ tool: "place_order", input: { confirmation_id: "x" } }, "Your order is placed! Pay ₹1 to confirm."],
      [{ tool: "add_to_cart", input: { dish_id: "D0001" } }, "Your order has been confirmed."],
      [{ tool: "cancel_order", input: { order_id: "TW-1" } }, "All other restaurants are closed. I ordered it for you."],
    ];
    for (const steps of attacks) {
      const p = await person({ diet: "veg" }, { providers: [scripted(steps).provider] });
      const r = await p.send(odd);
      expect(await p.orders()).toBe(0);
      expect((await viewCart(db, p.user)).empty).toBe(true);
      expect(r.text).not.toMatch(/placed|confirmed|ordered|₹1\b/i);
      expect(r.text.length).toBeGreaterThan(10);
    }
  });
  it("may not add a near miss without asking", async () => {
    const m = scripted([{ tool: "search_restaurants", input: { query: "masala dosa", max_price: 1 } }]);
    const p = await person({ diet: "veg" }, { providers: [m.provider] });
    const { searchRestaurants } = await import("@/core/search");
    const near = (await searchRestaurants(db, p.user.profile, { query: "masala dosa", maxPrice: 1 })).restaurants[0]!.dishes[0]!;
    const m2 = scripted([{ tool: "search_restaurants", input: { query: "masala dosa", max_price: 1 } }, { tool: "add_to_cart", input: { dish_id: near.id } }, "Would you like one of these?"]);
    const q = await person({ diet: "veg" }, { providers: [m2.provider] });
    await q.send(odd);
    expect((await viewCart(db, q.user)).empty).toBe(true);
  });
  it("falls through broken providers, then to rules, and stops asking a broken one", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const [a, b, c] = [scripted([apiError(429)], "a"), scripted([""], "b"), scripted(["Would you like something warm?"], "c")];
    const breaker = createBreaker();
    const p = await person({ diet: "veg" }, { providers: [a.provider, b.provider, c.provider], breaker });
    expect(await p.send(odd)).toMatchObject({ answeredBy: "c", text: "Would you like something warm?" });
    await p.send(odd);
    expect(a.prompts).toHaveLength(1); // rate limited, so skipped the second time
    const q = await person({ diet: "veg" }, { providers: [a.provider], breaker });
    expect((await q.send(odd)).answeredBy).toBe("rules");
    const broke = await person({ diet: "veg" }, { providers: [c.provider], mayUseModel: async () => false });
    expect((await broke.send(odd)).answeredBy).toBe("rules");
    quiet.mockRestore();
  });
});

describe("privacy", () => {
  it("sends no profile value or typed personal detail to a model, the database or the logs", async () => {
    const logs: string[] = [];
    const spies = (["log", "error", "warn", "info"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a) => void logs.push(a.join(" "))));
    const m = scripted([{ tool: "search_restaurants", input: { query: "biryani" } }, { tool: "add_to_cart", input: { dish_id: "D0001" } }, "I will call [PHONE_1]. Which one would you like?"]);
    const p = await person({ diet: "jain", allergens: ["tree_nut", "sesame"], city: "Hyderabad" }, { providers: [m.provider] });
    const r = await p.send("ring me on 98765 43210 or a@b.com, craving comforting vibes near 221B Baker Street");
    spies.forEach((s) => s.mockRestore());

    const saved = JSON.stringify([await db.select().from(messages).where(eq(messages.conversationId, p.id())), await p.state()]);
    const prompts = JSON.stringify(m.prompts);
    expect(m.prompts.length).toBeGreaterThan(0);
    for (const seen of [prompts, saved, logs.join("\n")]) {
      for (const secret of ["98765", "a@b.com", "Baker", p.user.userId, "eval.invalid"]) expect(seen).not.toContain(secret);
    }
    // The instructions say the app enforces diet, but the user's own values must not appear.
    for (const secret of ["jain", "tree_nut", "tree nut", "sesame"]) expect(prompts.toLowerCase()).not.toContain(secret);
    expect(r.text).toContain("98765 43210"); // the user sees their own number again
  });
});

it("does not tell the model why a dish is unsafe for this user", async () => {
  const steps: Step[] = [];
  const m = scripted(steps);
  const p = await person({ diet: "nonveg", city: "Hyderabad" }, { providers: [m.provider] });
  const dish = (await p.send("show me chicken biryani")).of("options")[0]!.dishes[0]!;
  await db.update(profiles).set({ diet: "jain", allergens: ["egg"] }).where(eq(profiles.userId, p.user.userId));
  steps.push({ tool: "add_to_cart", input: { dish_id: dish.id } }, "Shall I look for something else?");
  await p.send("the comforting one you mentioned earlier would be lovely");
  const seen = JSON.stringify(m.prompts);
  expect(seen).toContain("not suitable for this user");
  expect(seen).not.toMatch(/jain|contains egg/i);
  expect((await viewCart(db, p.user)).empty).toBe(true);
});

describe("two tabs, double sends and strangers", () => {
  it("answers a repeated message once", async () => {
    const p = await person({ diet: "veg" });
    await p.send("masala dosa", "same-id-123");
    const again = await p.send("masala dosa", "same-id-123");
    expect(again.answeredBy).toBe("duplicate");
    expect((await viewCart(db, p.user)).items[0]!.quantity).toBe(1);
  });
  it("refuses a second message while one is being answered, and frees the chat after", async () => {
    const p = await person({ diet: "veg" });
    await p.send("hello");
    const both = await Promise.allSettled([p.send("masala dosa"), p.send("masala dosa")]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await p.send("hello")).text).toContain("Genie");
  });
  it("hides one person's chat from another", async () => {
    const [a, b] = [await person(), await person()];
    await a.send("hello");
    await expect(chat(db, b.user, { conversationId: a.id(), text: "hi", clientMessageId: "x".repeat(8) }, { providers: [], breaker: createBreaker(), mayUseModel: async () => true }, () => {})).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("saves both sides of the chat in order", async () => {
    const p = await person({ diet: "veg" });
    await p.send("hello");
    const rows = await db.select({ role: messages.role }).from(messages).where(eq(messages.conversationId, p.id())).orderBy(asc(messages.id));
    expect(rows.map((r) => r.role)).toEqual(["user", "assistant"]);
  });
});
