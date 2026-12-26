import { and, asc, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "@/db/client";
import { cartItems, carts, dishes, profiles, restaurants } from "@/db/schema";
import { chosenAddress } from "./addresses";
import { peopleOf, tighten } from "./people";
import { MAX_QUANTITY } from "./constants";
import { DomainError, type ErrorCode } from "./errors";
import { etaMinutes } from "./eta";
import { checkDish } from "./policy";
import { normaliseAllergens } from "./profile";
import type { Caller } from "./tokens";

export type Problem = { code: ErrorCode; message: string };

// The description column is deliberately absent: it is untrusted text.
const dishColumns = {
  dishId: dishes.id, name: dishes.name, price: dishes.price, prepMinutes: dishes.prepMinutes, vegType: dishes.vegType,
  jainFriendly: dishes.jainFriendly, spiceLevel: dishes.spiceLevel, allergens: dishes.allergens, derivedAllergens: dishes.derivedAllergens,
  ontologyReviewed: dishes.ontologyReviewed, rating: dishes.rating, restaurantId: dishes.restaurantId,
  restaurantName: sql<string>`${restaurants.name}`.as("restaurant_name"), city: restaurants.city, isOpen: restaurants.isOpen,
  cuisine: restaurants.cuisine, lat: restaurants.lat, lng: restaurants.lng, openHours: restaurants.openHours,
  restaurantRating: sql<number>`${restaurants.rating}`.as("restaurant_rating"),
};

const selectDishes = (db: Db | Tx) => db.select(dishColumns).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId));
export type DishRow = Awaited<ReturnType<typeof selectDishes>>[number];

/** Every reason this person cannot order this dish right now. Empty means they can. */
export function dishProblems(caller: Caller, dish: DishRow, extraAllergens: readonly string[] = []): Problem[] {
  const problems: Problem[] = checkDish(caller.profile, dish, extraAllergens).map(({ code, message }) => ({ code, message }));
  if (dish.city !== caller.profile.city) {
    problems.push({ code: "OUT_OF_DELIVERY_AREA", message: `${dish.restaurantName} is in ${dish.city} and does not deliver to ${caller.profile.city}.` });
  }
  if (!dish.isOpen) problems.push({ code: "RESTAURANT_CLOSED", message: `${dish.restaurantName} is closed and cannot take orders.` });
  return problems;
}

export function assertOrderable(caller: Caller, dish: DishRow, extraAllergens: readonly string[]): void {
  const problems = dishProblems(caller, dish, extraAllergens);
  if (problems[0]) {
    throw new DomainError(
      problems[0].code,
      `${dish.name} cannot be ordered. ${problems.map((p) => p.message).join(" ")}`,
      "Use search_restaurants to find a dish that fits. Do not work around this.",
      { dish_id: dish.dishId, reasons: problems.map((p) => p.code) },
    );
  }
}

export async function getMenu(db: Db, caller: Caller, restaurantId: string) {
  const rows = await selectDishes(db).where(eq(dishes.restaurantId, restaurantId.trim().toUpperCase())).orderBy(asc(dishes.id));
  const first = rows[0];
  if (!first) throw new DomainError("NOT_FOUND", "There is no restaurant with that id.", "Use an id from search_restaurants.");
  return {
    restaurant: {
      id: first.restaurantId, name: first.restaurantName, city: first.city, cuisine: first.cuisine, rating: first.restaurantRating,
      open_hours: first.openHours, is_open: first.isOpen,
    },
    dishes: rows.map((d) => {
      const problems = dishProblems(caller, d);
      return {
        id: d.dishId, name: d.name, price: d.price, veg_type: d.vegType, jain_friendly: d.jainFriendly, spice_level: d.spiceLevel,
        allergens: [...new Set([...d.allergens, ...d.derivedAllergens])], rating: d.rating,
        eta_minutes: etaMinutes([d.prepMinutes], d, caller.profile), orderable: problems.length === 0, blocked_reasons: problems,
      };
    }),
  };
}

export type LockedCart = { id: string; version: number; excludeAllergens: string[]; addressId: string | null; noteToChef: string; payment: string; offerCode: string; deliverAt: Date | null; forPeople: string[] };
export const cartIdOf = (caller: Caller) => caller.chatId ?? caller.userId;
/** The user is checked as well as the id, so a wrong id can never open someone else's cart. */
const cartOf = (caller: Caller) => and(eq(carts.id, cartIdOf(caller)), eq(carts.userId, caller.userId));

/** Locks this chat's cart until the transaction ends, so changes and orders cannot interleave. */
export async function lockCart(tx: Tx, caller: Caller): Promise<LockedCart> {
  await tx.insert(carts).values({ id: cartIdOf(caller), userId: caller.userId, chatId: caller.chatId }).onConflictDoNothing();
  const [cart] = await tx.select({ id: carts.id, version: carts.version, excludeAllergens: carts.excludeAllergens, addressId: carts.addressId, noteToChef: carts.noteToChef, payment: carts.payment, offerCode: carts.offerCode, deliverAt: carts.deliverAt, forPeople: carts.forPeople }).from(carts).where(cartOf(caller)).for("update");
  if (!cart) throw new Error("cart row missing after insert");
  return cart;
}

export type Located = Caller & { address: string; addressLabel: string; contact: string; /** Names of the saved people who eat this too. */ people: string[] };
/** Reads the profile and this cart's address again inside the transaction, in case they changed since the request began. */
export async function freshCaller(tx: Db | Tx, userId: string, cartId = userId): Promise<Located> {
  const [p] = await tx.select().from(profiles).where(eq(profiles.userId, userId));
  if (!p) throw new DomainError("UNAUTHORIZED", "This account has no profile.");
  const a = await chosenAddress(tx, cartId, userId);
  const eaters = await peopleOf(tx, cartId, userId);
  const base = { ...tighten(p, eaters), budget: p.budget };
  const names = eaters.map((w) => w.name);
  if (a) return { userId, people: names, address: [a.address, a.recipient, a.phone].join("|"), addressLabel: `${a.label}, ${a.city}`, contact: [a.recipient, a.phone].filter(Boolean).join(", "), profile: { ...base, city: a.city, lat: a.lat, lng: a.lng } };
  return { userId, people: names, address: p.address, addressLabel: p.addressLabel ? `${p.addressLabel}, ${p.city}` : `${p.city} city centre`, contact: "", profile: { ...base, city: p.city as Caller["profile"]["city"], lat: p.lat, lng: p.lng } };
}

export async function cartLines(tx: Db | Tx, cartId: string) {
  return tx
    .select({ ...dishColumns, quantity: cartItems.quantity })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(cartItems.cartId, cartId))
    .orderBy(asc(cartItems.addedAt), asc(cartItems.dishId));
}
export type CartLine = Awaited<ReturnType<typeof cartLines>>[number];

export const cartTotal = (lines: CartLine[]) => lines.reduce((sum, l) => sum + l.price * l.quantity, 0);

function describeCart(caller: Located, lines: CartLine[], { excludeAllergens, noteToChef, deliverAt }: Pick<LockedCart, "excludeAllergens" | "noteToChef" | "deliverAt">) {
  const first = lines[0];
  const total = cartTotal(lines);
  const items = lines.map((l) => ({
    dish_id: l.dishId, name: l.name, quantity: l.quantity, unit_price: l.price, line_total: l.price * l.quantity,
    spice_level: l.spiceLevel, blocked_reasons: dishProblems(caller, l, excludeAllergens),
  }));
  return {
    empty: lines.length === 0,
    restaurant: first ? { id: first.restaurantId, name: first.restaurantName } : null,
    items,
    total,
    eta_minutes: first ? etaMinutes(lines.map((l) => l.prepMinutes), first, caller.profile) : null,
    exclude_allergens: excludeAllergens,
    deliver_to: caller.addressLabel,
    note_to_chef: noteToChef,
    deliver_at: deliverAt?.toISOString() ?? null,
    for_people: caller.people,
    over_budget: total > caller.profile.budget,
    can_preview: lines.length > 0 && items.every((i) => i.blocked_reasons.length === 0),
  };
}

export async function viewCart(db: Db, caller: Caller) {
  const [[cart], me, lines] = await Promise.all([
    db.select({ excludeAllergens: carts.excludeAllergens, noteToChef: carts.noteToChef, deliverAt: carts.deliverAt }).from(carts).where(cartOf(caller)),
    freshCaller(db, caller.userId, cartIdOf(caller)),
    cartLines(db, cartIdOf(caller)),
  ]);
  // The user is checked with the cart row, so without one there is nothing to show.
  return describeCart(me, cart ? lines : [], cart ?? { excludeAllergens: [], noteToChef: "", deliverAt: null });
}

export type AddToCart = {
  dishId: string;
  quantity?: number;
  mode?: "add" | "set";
  replacesDishId?: string;
  replaceCart?: boolean;
  excludeAllergens?: string[];
};

export async function addToCart(db: Db, caller: Caller, input: AddToCart) {
  const dishId = input.dishId.trim().toUpperCase();
  const replaces = input.replacesDishId?.trim().toUpperCase();
  const mode = input.mode ?? "add";
  if (input.quantity !== undefined && (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > MAX_QUANTITY)) {
    throw new DomainError("INVALID_INPUT", `quantity must be a whole number from 0 to ${MAX_QUANTITY}.`);
  }
  if (input.quantity === 0 && (mode === "add" || replaces)) {
    throw new DomainError("INVALID_INPUT", "quantity 0 only works with mode \"set\", which removes the dish.");
  }

  // Saved on its own first: a new allergy must hold even if the rest of this call is refused.
  const mentioned = normaliseAllergens(input.excludeAllergens ?? []);
  if (mentioned.length) {
    await db.transaction(async (tx) => {
      const cart = await lockCart(tx, caller);
      const all = [...new Set([...cart.excludeAllergens, ...mentioned])].sort();
      await tx.update(carts).set({ excludeAllergens: all, version: cart.version + 1 }).where(eq(carts.id, cart.id));
    });
  }

  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, caller);
    const me = await freshCaller(tx, caller.userId, cart.id);
    const lines = await cartLines(tx, cart.id);
    const line = (id: string) => and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, id));
    const finish = async () => {
      await tx.update(carts).set({ version: cart.version + 1, updatedAt: new Date() }).where(eq(carts.id, cart.id));
      return describeCart(me, await cartLines(tx, cart.id), cart);
    };

    if (input.quantity === 0) {
      if (!lines.some((l) => l.dishId === dishId)) throw new DomainError("NOT_FOUND", "That dish is not in the cart.", "Use view_cart to see what is.");
      await tx.delete(cartItems).where(line(dishId));
      return finish();
    }

    const [dish] = await selectDishes(tx).where(eq(dishes.id, dishId));
    if (!dish) throw new DomainError("NOT_FOUND", "There is no dish with that id.", "Use an id from search_restaurants or get_menu.");
    assertOrderable(me, dish, cart.excludeAllergens);

    const replaced = replaces ? lines.find((l) => l.dishId === replaces) : undefined;
    if (replaces && !replaced) throw new DomainError("NOT_FOUND", "The dish to replace is not in the cart.", "Use view_cart to see what is.");

    const kept = input.replaceCart ? [] : lines.filter((l) => l.dishId !== replaces);
    const other = kept.find((l) => l.restaurantId !== dish.restaurantId);
    if (other) {
      throw new DomainError(
        "RESTAURANT_CONFLICT",
        `The cart already has food from ${other.restaurantName}. One order can only come from one restaurant.`,
        "Ask the user whether to start a new cart. If they agree, call again with replace_cart true.",
      );
    }

    const wanted = input.quantity ?? replaced?.quantity ?? 1;
    const existing = kept.find((l) => l.dishId === dishId)?.quantity ?? 0;
    const quantity = mode === "add" ? existing + wanted : wanted;
    if (quantity > MAX_QUANTITY) throw new DomainError("INVALID_INPUT", `At most ${MAX_QUANTITY} of one dish per order.`);

    if (input.replaceCart) await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    else if (replaces) await tx.delete(cartItems).where(line(replaces));
    await tx
      .insert(cartItems)
      .values({ cartId: cart.id, dishId, quantity })
      .onConflictDoUpdate({ target: [cartItems.cartId, cartItems.dishId], set: { quantity } });
    return finish();
  });
}
