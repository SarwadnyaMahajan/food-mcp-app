import { createHash, randomBytes, randomInt } from "node:crypto";
import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Db, Tx } from "@/db/client";
import { cartItems, carts, confirmations, dishes, feedback, groups, orderEvents, orderItems, orders, profiles, type Snapshot } from "@/db/schema";
import { addressByLabel, MAIN, MOST_NOTE } from "./addresses";
import { assertOrderable, cartLines, cartTotal, freshCaller, lockCart, type CartLine, type Located, type LockedCart } from "./cart";
import { describeOffers, discountOn, findOffer, payment, type Payment } from "./checkout";
import { CONFIRMATION_TTL_MINUTES, RECONFIRM_ABOVE, SIMULATOR_SECONDS, type OrderStatus } from "./constants";
import { DomainError } from "./errors";
import { etaMinutes } from "./eta";
import { listPeople, tighten } from "./people";
import { isAllowed } from "./policy";
import { timeProblem, whenLabel } from "./schedule";
import type { Caller } from "./tokens";

const hashId = (id: string) => createHash("sha256").update(id).digest("hex");
const ORDER_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const newOrderId = () => `TW-${Array.from({ length: 10 }, () => ORDER_ALPHABET[randomInt(ORDER_ALPHABET.length)]).join("")}`;

async function issueConfirmation(tx: Tx, row: { userId: string; cartId: string; cartVersion: number; snapshot: Snapshot; total: number; stage: number }, now: Date) {
  const id = `cnf_${randomBytes(24).toString("base64url")}`;
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MINUTES * 60_000);
  await tx.insert(confirmations).values({ ...row, idHash: hashId(id), expiresAt });
  return { confirmation_id: id, expires_at: expiresAt.toISOString() };
}

/** Checks the whole cart again and describes exactly what would be ordered. */
function snapshotCart(caller: Located, lines: CartLine[], { excludeAllergens, noteToChef, payment, offerCode, deliverAt }: LockedCart): { snapshot: Snapshot; subtotal: number; discount: number; total: number } {
  const first = lines[0];
  if (!first) throw new DomainError("CART_EMPTY", "The cart is empty.", "Add a dish with add_to_cart first.");
  for (const line of lines) assertOrderable(caller, line, excludeAllergens);
  if (lines.some((l) => l.restaurantId !== first.restaurantId)) throw new Error("cart spans two restaurants");
  const subtotal = cartTotal(lines);
  const discount = discountOn(subtotal, offerCode);
  return {
    subtotal,
    discount,
    total: subtotal - discount,
    snapshot: {
      restaurantId: first.restaurantId,
      restaurantName: first.restaurantName,
      address: caller.address,
      addressLabel: caller.addressLabel,
      noteToChef,
      payment,
      discount,
      ...(deliverAt && { deliverAt: deliverAt.toISOString() }),
      etaMinutes: etaMinutes(lines.map((l) => l.prepMinutes), first, caller.profile),
      items: lines.map((l) => ({ dishId: l.dishId, name: l.name, unitPrice: l.price, quantity: l.quantity })),
    },
  };
}

/** Field by field, because Postgres does not keep the key order of stored JSON. */
const sameOrder = (a: Snapshot, b: Snapshot) => {
  const key = (s: Snapshot) =>
    JSON.stringify([s.restaurantId, s.address, s.noteToChef ?? "", s.payment ?? "cash", s.discount ?? 0, s.deliverAt ?? "", s.items.map((i) => [i.dishId, i.unitPrice, i.quantity]).sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1))]);
  return key(a) === key(b);
};

type Details = { deliverTo?: string; noteToChef?: string; payment?: Payment; offerCode?: string; /** null means as soon as possible. */ deliverAt?: Date | null };
/** Why this cart cannot arrive at its time, if it cannot. An empty cart has no restaurant to ask yet. */
function lateFor(at: Date, me: Located, lines: CartLine[], now: Date): string | null {
  const first = lines[0];
  return timeProblem(at, now, first && { name: first.restaurantName, openHours: first.openHours, etaMinutes: etaMinutes(lines.map((l) => l.prepMinutes), first, me.profile) });
}

/** Where one cart goes and when, what the kitchen should know, how it is paid and which offer it uses. Any change cancels an earlier preview. */
async function setDetails(db: Db, caller: Caller, input: Details, now: Date) {
  const note = input.noteToChef?.replace(/\s+/g, " ").trim();
  if (note && note.length > MOST_NOTE) throw new DomainError("INVALID_INPUT", `A note can have ${MOST_NOTE} characters.`);
  const offer = input.offerCode ? findOffer(input.offerCode) : undefined;
  if (input.offerCode && !offer) throw new DomainError("NOT_FOUND", `There is no offer called "${input.offerCode}".`, `Offers: ${describeOffers(0).map((o) => `${o.code}, ${o.detail}`).join(". ")}.`);
  await db.transaction(async (tx) => {
    const cart = await lockCart(tx, caller);
    const to = input.deliverTo === undefined ? undefined : await addressByLabel(tx, caller.userId, input.deliverTo);
    const addressId = to ? (to.id === MAIN ? null : to.id) : cart.addressId;
    const next = { addressId, noteToChef: note ?? cart.noteToChef, payment: input.payment ?? cart.payment, offerCode: input.offerCode === undefined ? cart.offerCode : (offer?.code ?? ""), deliverAt: input.deliverAt === undefined ? cart.deliverAt : input.deliverAt };
    if (offer) {
      const subtotal = cartTotal(await cartLines(tx, cart.id));
      if (subtotal < offer.from) throw new DomainError("OFFER_NOT_USABLE", `${offer.code} needs dishes for ₹${offer.from}, and the cart has ₹${subtotal}.`, "Add something, or order without the offer.");
    }
    if ((Object.keys(next) as (keyof typeof next)[]).some((k) => String(next[k]) !== String(cart[k]))) await tx.update(carts).set({ ...next, version: cart.version + 1 }).where(eq(carts.id, cart.id));
    if (input.deliverAt) {
      // After the update, because a new address changes how long it takes. A throw undoes everything.
      const problem = lateFor(input.deliverAt, await freshCaller(tx, caller.userId, cart.id), await cartLines(tx, cart.id), now);
      if (problem) throw new DomainError("TIME_NOT_POSSIBLE", problem, "Ask the user for another time.");
    }
  });
}

export async function previewOrder(db: Db, caller: Caller, input: { maxTotal?: number } & Details = {}, now = new Date()) {
  // Saved on its own first, so it holds even if the cart is still empty.
  const { maxTotal: _limit, ...details } = input;
  if (Object.values(details).some((v) => v !== undefined)) await setDetails(db, caller, details, now);
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, caller);
    const me = await freshCaller(tx, caller.userId, cart.id);
    const lines = await cartLines(tx, cart.id);
    const missed = cart.deliverAt && lateFor(cart.deliverAt, me, lines, now) ? cart.deliverAt : null;
    if (missed) {
      // The chosen time went by, or the cart changed since. The bill must never promise it.
      cart.deliverAt = null;
      cart.version++;
      await tx.update(carts).set({ deliverAt: null, version: cart.version }).where(eq(carts.id, cart.id));
    }
    const { snapshot, subtotal, discount, total } = snapshotCart(me, lines, cart);

    if (input.maxTotal !== undefined && total > input.maxTotal) {
      throw new DomainError("OVER_MAX_TOTAL", `The total is ₹${total}, above the limit of ₹${input.maxTotal}.`, "Remove or swap something, or ask the user to raise the limit.", { total });
    }
    const confirmation = await issueConfirmation(tx, { userId: caller.userId, cartId: cart.id, cartVersion: cart.version, snapshot, total, stage: 1 }, now);
    // Before any offer, so a discount cannot slip a large order past the second question.
    const second = subtotal > RECONFIRM_ABOVE;
    return {
      ...confirmation,
      restaurant: { id: snapshot.restaurantId, name: snapshot.restaurantName },
      items: snapshot.items.map((i) => ({ dish_id: i.dishId, name: i.name, quantity: i.quantity, unit_price: i.unitPrice, line_total: i.unitPrice * i.quantity })),
      subtotal,
      offer_code: discount ? cart.offerCode : "",
      discount,
      total,
      payment: payment(cart.payment),
      address: snapshot.addressLabel,
      note_to_chef: cart.noteToChef,
      eta_minutes: snapshot.etaMinutes,
      deliver_at: snapshot.deliverAt ?? null,
      for_people: me.people,
      safety_check: { diet: me.profile.diet, allergens_avoided: [...new Set([...me.profile.allergens, ...cart.excludeAllergens])].sort(), passed: true as const },
      warnings: [
        ...(total > me.profile.budget ? [`The total ₹${total} is above the usual budget of ₹${me.profile.budget}.`] : []),
        ...(cart.offerCode && !discount ? [`${cart.offerCode} no longer applies, because the dishes cost less now.`] : []),
        ...(missed ? [`It can no longer arrive ${whenLabel(missed, now)}, so it comes as soon as possible.`] : []),
      ],
      requires_second_confirmation: second,
      next_step: "Show this to the user and wait for a clear yes before calling place_order.",
    };
  });
}

export async function placeOrder(db: Db, caller: Caller, confirmationId: string, now = new Date()) {
  const idHash = hashId(confirmationId.trim());

  // Returned, not thrown, when the second confirmation must be saved: a throw would roll it back.
  const outcome = await db.transaction(async (tx) => {
    const cart = await lockCart(tx, caller);
    const [confirmation] = await tx
      .select()
      .from(confirmations)
      .where(and(eq(confirmations.idHash, idHash), eq(confirmations.userId, caller.userId), eq(confirmations.cartId, cart.id)))
      .for("update");
    if (!confirmation) throw new DomainError("CONFIRMATION_INVALID", "That confirmation id is not valid.", "Call preview_order, show it to the user, and use the new id.");

    if (confirmation.consumedAt) {
      const [order] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.confirmationHash, idHash));
      throw new DomainError("CONFIRMATION_USED", "This confirmation was already used, so no new order was placed.", "Use track_order to see the existing order.", { order_id: order?.id });
    }
    if (confirmation.expiresAt <= now) throw new DomainError("CONFIRMATION_EXPIRED", "That confirmation has expired.", "Call preview_order and ask the user again.");
    const changed = () => new DomainError("CART_CHANGED", "The order changed after the preview.", "Call preview_order and show the user the new version.");
    if (confirmation.cartVersion !== cart.version) throw changed();

    // Held until this order is saved, so an allergy added right now either stops it here or finds it in cancelUnsafe.
    await tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, caller.userId)).for("share");
    const me = await freshCaller(tx, caller.userId, cart.id);
    const lines = await cartLines(tx, cart.id);
    const { snapshot, subtotal, discount, total } = snapshotCart(me, lines, cart);
    if (cart.deliverAt && lateFor(cart.deliverAt, me, lines, now)) throw changed();
    if (total !== confirmation.total || !sameOrder(snapshot, confirmation.snapshot)) throw changed();

    if (subtotal > RECONFIRM_ABOVE && confirmation.stage < 2) {
      return { again: await issueConfirmation(tx, { userId: caller.userId, cartId: cart.id, cartVersion: cart.version, snapshot, total, stage: 2 }, now), total, subtotal };
    }

    const orderId = newOrderId();
    await tx.update(confirmations).set({ consumedAt: now }).where(eq(confirmations.idHash, idHash));
    await tx.insert(orders).values({
      id: orderId, userId: caller.userId, confirmationHash: idHash, restaurantId: snapshot.restaurantId, restaurantName: snapshot.restaurantName,
      address: snapshot.addressLabel, noteToChef: cart.noteToChef, contact: me.contact, payment: payment(cart.payment), offerCode: discount ? cart.offerCode : "", discount, total, etaMinutes: snapshot.etaMinutes, status: "PLACED", placedAt: now, deliverAt: cart.deliverAt, forPeople: me.people,
      diet: me.profile.diet, avoided: [...new Set([...me.profile.allergens, ...cart.excludeAllergens])].sort(),
    });
    await tx.insert(orderItems).values(snapshot.items.map((i) => ({ orderId, dishId: i.dishId, name: i.name, unitPrice: i.unitPrice, quantity: i.quantity })));
    await tx.insert(orderEvents).values({ orderId, status: "PLACED", at: now });
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx.update(carts).set({ version: cart.version + 1, excludeAllergens: [], noteToChef: "", offerCode: "", deliverAt: null, updatedAt: now }).where(eq(carts.id, cart.id));
    // Friends can no longer add to what was just ordered.
    await tx.update(groups).set({ closedAt: now }).where(and(eq(groups.cartId, cart.id), isNull(groups.closedAt)));
    return { orderId };
  });

  if (outcome.again) {
    throw new DomainError(
      "NEEDS_RECONFIRMATION",
      `No order was placed. ₹${outcome.subtotal} is above ₹${RECONFIRM_ABOVE}, so the user must confirm a second time.`,
      "Tell the user the total and ask again. Only after another clear yes, call place_order with the new confirmation_id.",
      { ...outcome.again, total: outcome.total },
    );
  }
  return trackOrder(db, caller, outcome.orderId, now);
}

/** When the kitchen starts. The demo kitchen needs four minutes, so an order for 8 pm arrives at 8 pm. */
const startsAt = (placedAt: Date, deliverAt: Date | null) => (deliverAt ? Math.max(placedAt.getTime(), deliverAt.getTime() - SIMULATOR_SECONDS.DELIVERED * 1000) : placedAt.getTime());

/** Milliseconds until an order reaches its next step by itself. Null when it is finished. */
export function msToNextStep(order: { status: OrderStatus; placed_at: string; deliver_at: string | null }, now = Date.now()): number | null {
  if (isFinal(order.status)) return null;
  const age = now - startsAt(new Date(order.placed_at), order.deliver_at ? new Date(order.deliver_at) : null);
  const next = Object.values(SIMULATOR_SECONDS).find((seconds) => seconds > 0 && seconds * 1000 > age);
  return next === undefined ? 0 : next * 1000 - age;
}

const FLOW = Object.entries(SIMULATOR_SECONDS) as [Exclude<OrderStatus, "CANCELLED">, number][];
const isFinal = (s: OrderStatus) => s === "DELIVERED" || s === "CANCELLED";
const canCancel = (s: OrderStatus) => s === "PLACED" || s === "ACCEPTED";

/** Locks the order and writes any status it should have reached by now, each with its own due time. */
async function advance(tx: Tx, caller: Caller, orderId: string | undefined, now: Date) {
  const [order] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.userId, caller.userId), orderId ? eq(orders.id, orderId.trim().toUpperCase()) : undefined))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(1)
    .for("update");
  if (!order) throw new DomainError("NOT_FOUND", orderId ? "There is no order with that id." : "There are no orders yet.");
  if (isFinal(order.status)) return order;

  const due = FLOW.map(([status, seconds]) => ({ status, at: new Date(seconds ? startsAt(order.placedAt, order.deliverAt) + seconds * 1000 : order.placedAt) })).filter((e) => e.at <= now);
  const latest = due.at(-1);
  if (!latest || latest.status === order.status) return order;
  await tx.insert(orderEvents).values(due.map((e) => ({ orderId: order.id, ...e }))).onConflictDoNothing();
  await tx.update(orders).set({ status: latest.status }).where(eq(orders.id, order.id));
  return { ...order, status: latest.status };
}

/**
 * Planned orders the kitchen has not started are checked again when a diet or an allergy changes, and cancelled if a dish no longer
 * fits. Returns the restaurants of those orders.
 */
export async function cancelUnsafe(tx: Tx, userId: string, now = new Date()): Promise<string[]> {
  const planned = await tx.select().from(orders).where(and(eq(orders.userId, userId), eq(orders.status, "PLACED"), isNotNull(orders.deliverAt))).for("update");
  const waiting = planned.filter((o) => startsAt(o.placedAt, o.deliverAt) + SIMULATOR_SECONDS.ACCEPTED * 1000 > now.getTime());
  if (!waiting.length) return [];
  const [p] = await tx.select({ diet: profiles.diet, allergens: profiles.allergens }).from(profiles).where(eq(profiles.userId, userId));
  const cards = await listPeople(tx, userId);
  const gone: string[] = [];
  for (const o of waiting) {
    const food = await tx.select({ vegType: dishes.vegType, jainFriendly: dishes.jainFriendly, allergens: dishes.allergens, derivedAllergens: dishes.derivedAllergens, ontologyReviewed: dishes.ontologyReviewed })
      .from(orderItems).innerJoin(dishes, eq(dishes.id, orderItems.dishId)).where(eq(orderItems.orderId, o.id));
    const rules = tighten(p!, cards.filter((c) => o.forPeople.includes(c.name)));
    if (food.every((d) => isAllowed(rules, d, o.avoided ?? []))) continue;
    await tx.insert(orderEvents).values({ orderId: o.id, status: "CANCELLED", at: now });
    await tx.update(orders).set({ status: "CANCELLED", cancelReason: "A dish no longer fits the diet and allergies you saved." }).where(eq(orders.id, o.id));
    gone.push(o.restaurantName);
  }
  return gone;
}

async function describeOrder(tx: Tx, order: typeof orders.$inferSelect) {
  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.dishId));
  const [given] = await tx.select({ stars: feedback.stars }).from(feedback).where(eq(feedback.orderId, order.id));
  const events = await tx.select().from(orderEvents).where(eq(orderEvents.orderId, order.id)).orderBy(asc(orderEvents.at));
  return {
    order_id: order.id,
    status: order.status,
    restaurant: { id: order.restaurantId, name: order.restaurantName },
    items: items.map((i) => ({ dish_id: i.dishId, name: i.name, quantity: i.quantity, unit_price: i.unitPrice, line_total: i.unitPrice * i.quantity })),
    offer_code: order.offerCode,
    discount: order.discount,
    total: order.total,
    payment: payment(order.payment),
    address: order.address,
    note_to_chef: order.noteToChef,
    eta_minutes: order.etaMinutes,
    deliver_at: order.deliverAt?.toISOString() ?? null,
    for_people: order.forPeople,
    cancel_reason: order.cancelReason,
    placed_at: order.placedAt.toISOString(),
    history: events.map((e) => ({ status: e.status as OrderStatus, at: e.at.toISOString() })),
    can_cancel: canCancel(order.status),
    your_rating: given?.stars ?? null,
    /** The demo simulator runs in minutes, faster than eta_minutes suggests. */
    simulated: true as const,
  };
}

export const trackOrder = (db: Db, caller: Caller, orderId?: string, now = new Date()) =>
  db.transaction(async (tx) => describeOrder(tx, await advance(tx, caller, orderId, now)));

/** Safe to repeat: cancelling a cancelled order just returns it. */
export async function cancelOrder(db: Db, caller: Caller, orderId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const order = await advance(tx, caller, orderId, now);
    if (order.status !== "CANCELLED") {
      if (!canCancel(order.status)) {
        throw new DomainError("NOT_CANCELLABLE", `The order is ${order.status.toLowerCase().replaceAll("_", " ")}, so it can no longer be cancelled.`, undefined, { status: order.status });
      }
      await tx.insert(orderEvents).values({ orderId: order.id, status: "CANCELLED", at: now });
      await tx.update(orders).set({ status: "CANCELLED" }).where(eq(orders.id, order.id));
    }
    return describeOrder(tx, { ...order, status: "CANCELLED" });
  });
}
