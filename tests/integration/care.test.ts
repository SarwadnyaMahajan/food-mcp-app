import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditOrders } from "@/audit/audit";
import { addToCart } from "@/core/cart";
import { placeOrder, previewOrder } from "@/core/orders";
import { searchRestaurants } from "@/core/search";
import { mealAt, suggestNow } from "@/core/suggest";
import type { Connection, Db } from "@/db/client";
import { confirmations, conversations, mcpTokens, orders, sessions, users } from "@/db/schema";
import { cleanUp } from "@/server/cleanup";
import { newUser, seededDb } from "../helpers";

let connection: Connection;
let db: Db;
beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());

const india = (time: string) => new Date(`2026-12-26T${time}:00+05:30`);
const days = (n: number) => new Date(Date.now() + n * 86_400_000);

describe("ideas for right now", () => {
  it.each([["04:59", "a late bite"], ["05:00", "breakfast"], ["10:59", "breakfast"], ["11:00", "lunch"], ["16:30", "an evening snack"], ["19:00", "dinner"], ["23:30", "a late bite"], ["00:10", "a late bite"]])("at %s in India it is time for %s", (time, meal) =>
    expect(mealAt(india(time)).meal).toBe(meal));
  it("offers only safe dishes that a tap can order, in every city, at every hour", async () => {
    for (const city of ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]) {
      for (const profile of [{ diet: "nonveg", allergens: [] }, { diet: "jain", allergens: ["peanut"] }]) {
        const me = await newUser(db, { city, ...profile });
        for (const time of ["08:00", "13:00", "17:00", "20:00", "23:30"]) {
          const { dishes } = await suggestNow(db, me, india(time));
          if (profile.diet === "nonveg") expect(dishes.length, `${city} ${time}`).toBeGreaterThan(0);
          for (const d of dishes) expect((await searchRestaurants(db, me.profile, { query: d.name })).exact_match, d.name).toBe(true);
        }
      }
    }
  }, 60_000);
  it("offers the usual only after a real order", async () => {
    const me = await newUser(db);
    expect((await suggestNow(db, me)).usual).toBeNull();
    const dish = (await searchRestaurants(db, me.profile, {})).restaurants[0]!;
    await addToCart(db, me, { dishId: dish.dishes[0]!.id });
    await placeOrder(db, me, (await previewOrder(db, me)).confirmation_id);
    expect((await suggestNow(db, me)).usual).toMatchObject({ restaurant: dish.name });
  });
});

describe("daily clean-up", () => {
  const here = async (id: string) => (await db.$count(users, eq(users.id, id))) === 1;
  const person = async (email: string, createdAt = new Date()) => {
    const id = randomUUID();
    await db.insert(users).values({ id, name: "P", email, createdAt });
    return id;
  };
  it("removes what has expired and nothing else", async () => {
    const live = await newUser(db);
    const expired = await newUser(db);
    await db.update(mcpTokens).set({ expiresAt: days(-1) }).where(eq(mcpTokens.userId, expired.userId));
    const [oldGuest, activeGuest, newGuest, member] = [await person("guest-1@example.com", days(-40)), await person("guest-2@example.com", days(-40)), await person("guest-3@example.com"), await person("asha@example.org", days(-400))];
    await db.insert(sessions).values({ id: "s1", userId: activeGuest, token: "t1", expiresAt: days(2), createdAt: new Date(), updatedAt: new Date() });
    const [oldChat, newChat] = [randomUUID(), randomUUID()];
    await db.insert(conversations).values([{ id: oldChat, userId: member, state: {}, lastActiveAt: days(-31) }, { id: newChat, userId: member, state: {}, lastActiveAt: days(-29) }]);

    await cleanUp(db);
    expect(await Promise.all([live.userId, expired.userId, oldGuest, activeGuest, newGuest, member].map(here))).toEqual([true, false, false, true, true, true]);
    expect((await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.userId, member))).map((c) => c.id)).toEqual([newChat]);
  });
  it("keeps the proof behind every order, so the safety audit stays at zero", async () => {
    const me = await newUser(db);
    const dish = (await searchRestaurants(db, me.profile, {})).restaurants[0]!.dishes[0]!;
    await addToCart(db, me, { dishId: dish.id });
    await previewOrder(db, me); // never used
    await placeOrder(db, me, (await previewOrder(db, me)).confirmation_id);
    await cleanUp(db, days(2));
    expect(await db.$count(orders, eq(orders.userId, me.userId))).toBe(1);
    expect(await db.$count(confirmations, eq(confirmations.userId, me.userId))).toBe(1);
    expect(await auditOrders(db)).toMatchObject({ clean: true });
  });
});
