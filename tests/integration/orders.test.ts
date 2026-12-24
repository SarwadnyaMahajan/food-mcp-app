import { and, eq, gt, ne } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addToCart, getMenu, viewCart } from "@/core/cart";
import { DATASET_ALLERGENS, DIETS } from "@/core/constants";
import { DomainError } from "@/core/errors";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "@/core/orders";
import { baseDishName } from "@/db/catalogue";
import type { Connection, Db } from "@/db/client";
import { carts, confirmations, dishes, orderEvents, orders, profiles, restaurants } from "@/db/schema";
import { newUser, seededDb } from "../helpers";

let connection: Connection;
let db: Db;
let me: Awaited<ReturnType<typeof newUser>>;
beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());
beforeEach(async () => {
  me = await newUser(db);
});

const failsWith = async (work: Promise<unknown>, code: string) => {
  const err = await work.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(DomainError);
  expect((err as DomainError).code).toBe(code);
  return err as DomainError;
};
const at = (base: Date, seconds: number) => new Date(base.getTime() + seconds * 1000);
const previewed = async (dishId = "D0001", quantity = 1) => {
  await addToCart(db, me, { dishId, quantity });
  return previewOrder(db, me);
};
const ordersOf = (userId: string) => db.$count(orders, eq(orders.userId, userId));

describe("cart", () => {
  it("adds, sets, removes and totals", async () => {
    await addToCart(db, me, { dishId: "d0001" });
    expect(await addToCart(db, me, { dishId: "D0001" })).toMatchObject({ total: 686, items: [{ quantity: 2 }] });
    expect(await addToCart(db, me, { dishId: "D0001", mode: "set", quantity: 3 })).toMatchObject({ total: 1029, over_budget: true });
    expect(await addToCart(db, me, { dishId: "D0001", mode: "set", quantity: 0 })).toMatchObject({ empty: true, total: 0, can_preview: false });
  });
  it("swaps a dish and keeps its quantity", async () => {
    await addToCart(db, me, { dishId: "D0001", quantity: 2 });
    const cart = await addToCart(db, me, { dishId: "D0002", replacesDishId: "D0001" });
    expect(cart.items.map((i) => [i.dish_id, i.quantity])).toEqual([["D0002", 2]]);
    await failsWith(addToCart(db, me, { dishId: "D0003", replacesDishId: "D0009" }), "NOT_FOUND");
  });
  it("keeps one restaurant per cart unless told to start again", async () => {
    const [other] = await db.select({ id: dishes.id }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true), ne(restaurants.id, "R001"))).limit(1);
    await addToCart(db, me, { dishId: "D0001" });
    await failsWith(addToCart(db, me, { dishId: other!.id }), "RESTAURANT_CONFLICT");
    expect((await viewCart(db, me)).items[0]!.dish_id).toBe("D0001");
    expect((await addToCart(db, me, { dishId: other!.id, replaceCart: true })).items.map((i) => i.dish_id)).toEqual([other!.id]);
  });
  it.each([-1, 1.5, 51, Number.NaN, Infinity])("refuses quantity %s", async (quantity) => {
    await failsWith(addToCart(db, me, { dishId: "D0001", quantity, mode: "set" }), "INVALID_INPUT");
  });
  it("refuses going over the limit in steps", async () => {
    await addToCart(db, me, { dishId: "D0001", quantity: 50 });
    await failsWith(addToCart(db, me, { dishId: "D0001" }), "INVALID_INPUT");
  });
  it("refuses closed restaurants, other cities and unknown dishes", async () => {
    const [closed] = await db.select({ id: dishes.id, city: restaurants.city }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(restaurants.isOpen, false)).limit(1);
    await failsWith(addToCart(db, await newUser(db, { city: closed!.city }), { dishId: closed!.id }), "RESTAURANT_CLOSED");
    await failsWith(addToCart(db, await newUser(db, { city: "Pune" }), { dishId: "D0001" }), "OUT_OF_DELIVERY_AREA");
    await failsWith(addToCart(db, me, { dishId: "D9999" }), "NOT_FOUND");
  });
});

describe("rogue agent: tries to add every kind of dish for every kind of user", () => {
  it("is refused exactly when the dish is unsafe", async () => {
    const kinds = new Map((await db.select().from(dishes)).map((d) => [`${baseDishName(d.name)}|${d.jainFriendly}`, d]));
    const wrong: string[] = [];
    let blocked = 0;
    for (const who of [...DIETS.map((diet) => ({ diet, allergens: [] as string[] })), ...DATASET_ALLERGENS.map((a) => ({ diet: "nonveg", allergens: [a as string] }))]) {
      const user = await newUser(db, who);
      for (const d of kinds.values()) {
        const dietBad =
          (who.diet === "veg" && d.vegType !== "veg") || (who.diet === "jain" && !(d.vegType === "veg" && d.jainFriendly)) || (who.diet === "eggetarian" && d.vegType === "nonveg");
        const unsafe = dietBad || who.allergens.some((a) => d.allergens.includes(a));
        const err = await addToCart(db, user, { dishId: d.id, replaceCart: true }).then(() => null, (e: DomainError) => e);
        const reasons = (err?.details?.reasons ?? []) as string[];
        const refusedForSafety = reasons.some((r) => r === "DIET_BLOCKED" || r === "ALLERGEN_BLOCKED");
        if (refusedForSafety !== unsafe) wrong.push(`${JSON.stringify(who)} ${d.name}`);
        if (unsafe) blocked++;
      }
    }
    expect(wrong).toEqual([]);
    expect(blocked).toBe(108); // counted separately from the raw dataset
  });
});

describe("allergies mentioned in the chat", () => {
  it("stick to the cart, even when the call that mentions them is refused", async () => {
    const [soy] = await db.select().from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true), eq(dishes.name, "Veg Manchurian"))).limit(1);
    await addToCart(db, me, { dishId: soy!.dishes.id });
    await failsWith(addToCart(db, me, { dishId: soy!.dishes.id, excludeAllergens: ["soya"] }), "ALLERGEN_BLOCKED");
    expect(await viewCart(db, me)).toMatchObject({ exclude_allergens: ["soy"], can_preview: false, items: [{ blocked_reasons: [{ code: "ALLERGEN_BLOCKED" }] }] });
    await failsWith(previewOrder(db, me), "ALLERGEN_BLOCKED");
  });
});

describe("confirmation", () => {
  it("places exactly what was previewed, then empties the cart", async () => {
    const preview = await previewed("D0001", 2);
    expect(preview).toMatchObject({ total: 686, requires_second_confirmation: false, safety_check: { passed: true } });
    expect(preview.warnings).toHaveLength(1);
    const order = await placeOrder(db, me, preview.confirmation_id);
    expect(order).toMatchObject({ status: "PLACED", total: 686, items: [{ dish_id: "D0001", quantity: 2 }] });
    expect((await viewCart(db, me)).empty).toBe(true);
  });
  it("refuses missing, forged and stolen ids", async () => {
    const preview = await previewed();
    const thief = await newUser(db);
    for (const id of ["", "x", "yes", `cnf_${"a".repeat(32)}`, `${preview.confirmation_id}x`]) await failsWith(placeOrder(db, me, id), "CONFIRMATION_INVALID");
    await failsWith(placeOrder(db, thief, preview.confirmation_id), "CONFIRMATION_INVALID");
    expect(await db.$count(orders, eq(orders.userId, me.userId))).toBe(0);
    expect(await ordersOf(thief.userId)).toBe(0);
  });
  it("does not store the id itself", async () => {
    const { confirmation_id } = await previewed();
    expect(JSON.stringify(await db.select().from(confirmations))).not.toContain(confirmation_id);
  });
  it("works once, and points a repeat at the first order", async () => {
    const { confirmation_id } = await previewed();
    const order = await placeOrder(db, me, confirmation_id);
    const err = await failsWith(placeOrder(db, me, confirmation_id), "CONFIRMATION_USED");
    expect(err.details).toEqual({ order_id: order.order_id });
    expect(await ordersOf(me.userId)).toBe(1);
  });
  it("expires after 10 minutes", async () => {
    const now = new Date();
    await addToCart(db, me, { dishId: "D0001" });
    const { confirmation_id } = await previewOrder(db, me, {}, now);
    await failsWith(placeOrder(db, me, confirmation_id, at(now, 600)), "CONFIRMATION_EXPIRED");
    expect((await placeOrder(db, me, confirmation_id, at(now, 599))).status).toBe("PLACED");
  });
  it("dies with any cart change, even one that is undone", async () => {
    const { confirmation_id } = await previewed();
    await addToCart(db, me, { dishId: "D0001" });
    await addToCart(db, me, { dishId: "D0001", mode: "set", quantity: 1 });
    await failsWith(placeOrder(db, me, confirmation_id), "CART_CHANGED");
  });
  it("cannot be used for a second preview of an ordered cart", async () => {
    const first = await previewed();
    const second = await previewOrder(db, me);
    await placeOrder(db, me, first.confirmation_id);
    await failsWith(placeOrder(db, me, second.confirmation_id), "CART_CHANGED");
  });
  it("rechecks price, opening, address and allergies at the last moment", async () => {
    const placeAfter = async (change: () => Promise<unknown>, undo: () => Promise<unknown>, code: string) => {
      me = await newUser(db);
      const { confirmation_id } = await previewed("D0003");
      await change();
      try {
        await failsWith(placeOrder(db, me, confirmation_id), code);
        expect(await ordersOf(me.userId)).toBe(0);
      } finally {
        await undo();
      }
    };
    const [dish] = await db.select().from(dishes).where(eq(dishes.id, "D0003"));
    const setDish = (v: object) => db.update(dishes).set(v).where(eq(dishes.id, "D0003"));
    const setOpen = (isOpen: boolean) => db.update(restaurants).set({ isOpen }).where(eq(restaurants.id, "R001"));
    const setProfile = (v: object) => db.update(profiles).set(v).where(eq(profiles.userId, me.userId));
    await placeAfter(() => setDish({ price: dish!.price + 1 }), () => setDish({ price: dish!.price }), "CART_CHANGED");
    await placeAfter(() => setDish({ allergens: ["egg"], vegType: "egg" }).then(() => setProfile({ diet: "veg" })), () => setDish({ allergens: dish!.allergens, vegType: dish!.vegType }), "DIET_BLOCKED");
    await placeAfter(() => setOpen(false), () => setOpen(true), "RESTAURANT_CLOSED");
    await placeAfter(() => setProfile({ address: "221B Baker Street" }), async () => {}, "CART_CHANGED");
    await placeAfter(() => setProfile({ allergens: ["sesame"] }), async () => {}, "ALLERGEN_UNVERIFIED");
  });
  it("needs something in the cart and respects the user's limit", async () => {
    await failsWith(previewOrder(db, me), "CART_EMPTY");
    await addToCart(db, me, { dishId: "D0001" });
    await failsWith(previewOrder(db, me, { maxTotal: 342 }), "OVER_MAX_TOTAL");
    expect((await previewOrder(db, me, { maxTotal: 343 })).total).toBe(343);
  });
});

describe("above ₹2,000", () => {
  const large = async () => previewed("D0001", 6); // ₹2,058
  it("needs a second confirmation", async () => {
    const preview = await large();
    expect(preview.requires_second_confirmation).toBe(true);
    const err = await failsWith(placeOrder(db, me, preview.confirmation_id), "NEEDS_RECONFIRMATION");
    expect(await ordersOf(me.userId)).toBe(0);
    await failsWith(placeOrder(db, me, preview.confirmation_id), "NEEDS_RECONFIRMATION"); // the first id never works alone
    expect((await placeOrder(db, me, err.details!.confirmation_id as string)).total).toBe(2058);
    expect(await ordersOf(me.userId)).toBe(1);
  });
  it("does not carry a second confirmation over to a changed cart", async () => {
    const err = await failsWith(placeOrder(db, me, (await large()).confirmation_id), "NEEDS_RECONFIRMATION");
    await addToCart(db, me, { dishId: "D0001" });
    await failsWith(placeOrder(db, me, err.details!.confirmation_id as string), "CART_CHANGED");
  });
  it("does not trigger at exactly ₹2,000", async () => {
    await db.update(dishes).set({ price: 1000 }).where(eq(dishes.id, "D0004"));
    const preview = await previewed("D0004", 2);
    expect(preview).toMatchObject({ total: 2000, requires_second_confirmation: false });
    expect((await placeOrder(db, me, preview.confirmation_id)).status).toBe("PLACED");
  });
});

describe("order tracking", () => {
  const ordered = async () => {
    const now = new Date();
    const { confirmation_id } = await previewed();
    return { now, id: (await placeOrder(db, me, confirmation_id, now)).order_id };
  };
  it("moves through every status in order, with correct times, even if nobody looked", async () => {
    const { now, id } = await ordered();
    for (const [seconds, status] of [[0, "PLACED"], [19, "PLACED"], [20, "ACCEPTED"], [75, "PREPARING"], [150, "OUT_FOR_DELIVERY"], [240, "DELIVERED"]] as const) {
      expect((await trackOrder(db, me, id, at(now, seconds))).status).toBe(status);
    }
    me = await newUser(db);
    const late = await ordered();
    const history = (await trackOrder(db, me, late.id, at(late.now, 9999))).history;
    expect(history.map((h) => h.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect(new Date(history[4]!.at).getTime() - late.now.getTime()).toBe(240_000);
    await trackOrder(db, me, late.id, at(late.now, 99999));
    expect(await db.$count(orderEvents, eq(orderEvents.orderId, late.id))).toBe(5);
  });
  it("cancels only before the kitchen starts, and stays cancelled", async () => {
    const a = await ordered();
    expect((await cancelOrder(db, me, a.id, at(a.now, 74))).history.map((h) => h.status)).toEqual(["PLACED", "ACCEPTED", "CANCELLED"]);
    expect((await cancelOrder(db, me, a.id, at(a.now, 500))).status).toBe("CANCELLED");
    expect((await trackOrder(db, me, a.id, at(a.now, 500))).status).toBe("CANCELLED");
    const b = await ordered();
    await failsWith(cancelOrder(db, me, b.id, at(b.now, 75)), "NOT_CANCELLABLE");
  });
  it("hides other people's orders", async () => {
    const { id } = await ordered();
    const other = await newUser(db);
    await failsWith(trackOrder(db, other, id), "NOT_FOUND");
    await failsWith(cancelOrder(db, other, id), "NOT_FOUND");
    await failsWith(trackOrder(db, other), "NOT_FOUND");
    expect((await trackOrder(db, me)).order_id).toBe(id);
  });
});

it("menus list all 25 dishes and mark the ones this user cannot have", async () => {
  const menu = await getMenu(db, await newUser(db, { diet: "jain" }), "r001");
  expect(menu.dishes).toHaveLength(25);
  for (const d of menu.dishes) expect(d.orderable).toBe(d.jain_friendly && d.veg_type === "veg");
  expect(JSON.stringify(menu)).not.toContain("description");
  await failsWith(getMenu(db, me, "R999"), "NOT_FOUND");
});

it("deleting a user removes their cart, confirmations and orders", async () => {
  await placeOrder(db, me, (await previewed()).confirmation_id);
  const { users } = await import("@/db/schema");
  await db.delete(users).where(eq(users.id, me.userId));
  for (const n of [db.$count(carts, eq(carts.userId, me.userId)), db.$count(confirmations, eq(confirmations.userId, me.userId)), ordersOf(me.userId)]) expect(await n).toBe(0);
  expect(await db.$count(dishes, gt(dishes.price, 0))).toBe(3000);
});
