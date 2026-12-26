import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chat } from "@/agent/chat";
import type { ChatEvent } from "@/agent/genie";
import { parseCommand } from "@/agent/parse";
import { deleteAddress, listAddresses, saveAddress } from "@/core/addresses";
import { previewOrder } from "@/core/orders";
import type { Caller } from "@/core/tokens";
import type { Connection, Db } from "@/db/client";
import { orders, profiles } from "@/db/schema";
import { createBreaker } from "@/server/breaker";
import { newUser, seededDb } from "../helpers";

let connection: Connection;
let db: Db;
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
beforeAll(async () => { connection = await seededDb(); db = connection.db; });
afterAll(() => connection.close());

type Of<T extends ChatEvent["type"]> = Extract<ChatEvent, { type: T }>;
function talk(me: Caller) {
  let id: string | undefined;
  return async (text: string) => {
    const events: ChatEvent[] = [];
    id = await chat(db, me, { conversationId: id, text, clientMessageId: randomUUID() }, { providers: [], breaker: createBreaker(), mayUseModel: async () => true }, (e) => void (e.type !== "start" && events.push(e as ChatEvent)));
    const all = <T extends ChatEvent["type"]>(type: T) => events.filter((e): e is Of<T> => e.type === type);
    return { text: all("text").map((e) => e.text).join(" "), bill: all("preview").at(-1)?.preview, choices: all("choices")[0]?.choices.map((c) => c.label), order: all("order")[0]?.order, cart: all("cart").at(-1)?.cart, allergies: all("allergies")[0]?.allergens };
  };
}
const office = { label: "Office", address: "12 Secret Tower", city: "Bengaluru" };
const mom = { label: "Mom", address: "9 Hidden Lane", city: "Mumbai", recipient: "Sunita", phone: "98765 43210" };
const person = () => newUser(db, { diet: "veg", budget: 5000 });

describe("where it goes", () => {
  it("shows the address on the bill, and does not ask when there is only one", async () => {
    const r = await talk(await person())("one masala dosa");
    expect(r.bill?.address).toBe("Bengaluru city centre");
    expect(r.text).toMatch(/It goes to Bengaluru city centre\. You can also add a note for the chef\. Shall I place it\?$/);
  });
  it("asks once when there are several, and the order goes to the chosen one", async () => {
    const me = await person();
    await saveAddress(db, me.userId, office);
    const say = talk(me);
    const asked = await say("one masala dosa");
    expect([asked.bill, asked.choices]).toEqual([undefined, ["Main address", "Office", "Add a new address"]]);
    expect(asked.text).toMatch(/Where should it go\?$/);
    expect((await say("Deliver to Office")).bill?.address).toBe("Office, Bengaluru");
    expect((await say("make it 2")).bill?.address).toBe("Office, Bengaluru");
    const done = await say("yes");
    expect(done.order?.address).toBe("Office, Bengaluru");
    expect(JSON.stringify(done)).not.toContain("Secret Tower");
  });
  it("sends food to somebody else in another city, and empties the cart only after a yes", async () => {
    const me = await person();
    await saveAddress(db, me.userId, mom);
    const say = talk(me);
    await say("one masala dosa");
    const asked = await say("send it to mom");
    expect(asked.text).toMatch(/does not deliver to Mumbai\. Shall I empty the cart/);
    expect(asked.cart?.items).toHaveLength(1);
    expect((await say("yes")).cart?.empty).toBe(true);
    const bill = await say("one masala dosa");
    expect(bill.bill?.address).toBe("Mom, Mumbai");
    const { order } = await say("yes");
    const [saved] = await db.select().from(orders).where(eq(orders.id, order!.order_id));
    expect([saved!.address, saved!.contact]).toEqual(["Mom, Mumbai", "Sunita, 9876543210"]);
    expect(JSON.stringify(order)).not.toMatch(/Sunita|98765|Hidden/);
  });
  it("cancels an open bill when its address is changed or deleted", async () => {
    const me = await person();
    const id = (await saveAddress(db, me.userId, office))[1]!.id;
    const say = talk(me);
    await say("one masala dosa");
    await say("office pe bhejo");
    await saveAddress(db, me.userId, { ...office, address: "Another tower" }, id);
    expect((await say("yes")).order).toBeUndefined();
    await deleteAddress(db, me.userId, id);
    const again = await say("yes");
    expect([again.order, again.bill?.address]).toEqual([undefined, "Bengaluru city centre"]);
  });
  it("keeps one person's addresses away from another, and refuses bad ones", async () => {
    const [me, other] = [await person(), await person()];
    const id = (await saveAddress(db, me.userId, office))[1]!.id;
    await expect(saveAddress(db, other.userId, office, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await deleteAddress(db, other.userId, id);
    expect(await listAddresses(db, me.userId)).toHaveLength(2);
    await expect(previewOrder(db, other, { deliverTo: "Office" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(saveAddress(db, me.userId, office)).rejects.toThrow("already have");
    for (const bad of [{ ...mom, phone: "12345" }, { ...mom, phone: "" }, { ...mom, city: "Paris" }, { ...mom, label: "<b>" }]) await expect(saveAddress(db, me.userId, bad)).rejects.toThrow();
  });
});

describe("a note for the chef", () => {
  it("is asked for, shown on the bill, and goes with that order only", async () => {
    const say = talk(await person());
    await say("one masala dosa");
    expect((await say("Add a note for the chef")).text).toBe("What should I tell the chef?");
    // On its own this would swap the dish.
    const noted = await say("less spicy");
    expect(noted.cart?.note_to_chef).toBe("less spicy");
    expect([noted.bill?.note_to_chef, noted.bill?.items[0]?.name]).toEqual(["less spicy", expect.stringContaining("Masala Dosa")]);
    expect((await say("yes")).order?.note_to_chef).toBe("less spicy");
    expect((await say("one masala dosa")).bill?.note_to_chef).toBe("");
  });
  it("also turns an allergy in the note into a rule", async () => {
    const say = talk(await person());
    await say("one masala dosa");
    const r = await say("tell the chef no peanuts please");
    expect(r.text).toContain("I also leave out every dish with peanut");
    expect(r.cart?.exclude_allergens ?? (await say("cart")).cart?.exclude_allergens).toContain("peanut");
  });
  it.each([["chef ko bolo kam teekha", "kam teekha"], ["Note for the chef: No Onion", "No Onion"], ["ask the kitchen to pack it well", "pack it well"], ["remove the note", ""]])("reads %j", (t, text) => expect(parseCommand(t)).toEqual({ kind: "note", text }));
  it("leaves other messages alone", () => {
    for (const t of ["send me something spicy", "deliver in 30 minutes", "note that i like paneer", "ask the restaurant if it is open"]) expect([t, parseCommand(t)?.kind === "note" || parseCommand(t)?.kind === "address"]).toEqual([t, false]);
  });
});

describe("allergies are told once", () => {
  const saved = async (me: Caller) => (await db.select().from(profiles).where(eq(profiles.userId, me.userId)))[0]!.allergens;
  it("keeps one in the profile, so every later chat knows it", async () => {
    const me = await person();
    const r = await talk(me)("I am allergic to milk, eggs and wheat");
    expect(r.allergies).toEqual(["dairy", "egg", "gluten"]);
    expect(r.text).toContain("you never have to tell me again");
    expect(await saved(me)).toEqual(["dairy", "egg", "gluten"]);
  });
  it("does not save a wish for today, someone else's allergy, or a word we have no data on", async () => {
    const me = await person();
    for (const t of ["no dairy please", "my friend is allergic to peanuts", "I am allergic to kiwi"]) await talk(me)(t);
    expect(await saved(me)).toEqual([]);
  });
});
