import { randomBytes } from "node:crypto";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { groupItems, groups, users } from "@/db/schema";
import { addToCart, freshCaller, getMenu, lockCart, viewCart } from "./cart";
import { DomainError } from "./errors";
import type { Caller } from "./tokens";

/**
 * Friends add dishes to the cart of one of the host's chats through a link. Each dish must suit the friend who adds it and the host.
 * Only the host can order, and any change cancels a preview the host has already seen.
 */

const OPEN_HOURS = 3;
const MOST_PER_ADD = 5;
const MOST_FRIENDS = 10;
const CODE = /^[A-Za-z0-9_-]{16}$/;

const firstName = (name: string) => name.trim().split(/\s+/)[0]?.slice(0, 20) || "Friend";
/** A group ends by itself after a few hours. Ordering its cart closes it too. */
const stillOpen = (now: Date) => and(isNull(groups.closedAt), gt(groups.expiresAt, now));
/** The group of this chat only. Another chat has its own cart, so it can have its own group. */
const ofChat = (host: Caller) => and(eq(groups.hostId, host.userId), eq(groups.cartId, host.chatId ?? host.userId));

const added = (db: Db, code: string) =>
  db.select({ by: groupItems.name, dish_id: groupItems.dishId, quantity: groupItems.quantity }).from(groupItems).where(eq(groupItems.code, code)).orderBy(asc(groupItems.id));

export async function startGroup(db: Db, host: Caller, now = new Date()) {
  const code = randomBytes(12).toString("base64url");
  await db.transaction(async (tx) => {
    const cart = await lockCart(tx, host);
    await tx.update(groups).set({ closedAt: now }).where(and(ofChat(host), isNull(groups.closedAt)));
    await tx.insert(groups).values({ code, hostId: host.userId, cartId: cart.id, createdAt: now, expiresAt: new Date(now.getTime() + OPEN_HOURS * 3_600_000) });
  });
  return { code, added: [] as Awaited<ReturnType<typeof added>> };
}

export const stopGroup = (db: Db, host: Caller, now = new Date()) =>
  db.update(groups).set({ closedAt: now }).where(and(ofChat(host), isNull(groups.closedAt)));

/** This chat's open group, for the cart panel. */
export async function myGroup(db: Db, host: Caller, now = new Date()) {
  const [g] = await db.select({ code: groups.code }).from(groups).where(and(ofChat(host), stillOpen(now)));
  return g ? { code: g.code, added: await added(db, g.code) } : null;
}

async function findGroup(db: Db, code: string, now: Date) {
  const [g] = CODE.test(code)
    ? await db.select({ code: groups.code, hostId: groups.hostId, cartId: groups.cartId, hostName: users.name }).from(groups).innerJoin(users, eq(users.id, groups.hostId)).where(and(eq(groups.code, code), stillOpen(now)))
    : [];
  if (!g) throw new DomainError("NOT_FOUND", "This group order has ended.", "Ask your friend for a new link.");
  return g;
}

/** The host, acting in the chat the group was started from. */
const hostOf = async (db: Db, g: { hostId: string; cartId: string | null }): Promise<Caller> =>
  ({ ...(await freshCaller(db, g.hostId, g.cartId ?? g.hostId)), chatId: g.cartId && g.cartId !== g.hostId ? g.cartId : undefined });

/** What a friend sees: the shared cart and the dishes that suit both of them. Never the host's address, diet or allergies. */
export async function viewGroup(db: Db, friend: Caller, code: string, now = new Date()) {
  const g = await findGroup(db, code, now);
  const host = await hostOf(db, g);
  const cart = await viewCart(db, host);
  const mine = friend.userId === g.hostId;
  const base = { host: firstName(g.hostName), mine, restaurant: cart.restaurant, items: cart.items.map((i) => ({ dish_id: i.dish_id, name: i.name, quantity: i.quantity, line_total: i.line_total })), total: cart.total, added: await added(db, g.code) };
  if (!cart.restaurant) return { ...base, menu: [] };
  // The friend's menu is checked in the host's city, because that is where the food goes.
  const [forHost, forFriend] = await Promise.all([
    getMenu(db, host, cart.restaurant.id),
    getMenu(db, { ...friend, profile: { ...friend.profile, city: host.profile.city } }, cart.restaurant.id),
  ]);
  const avoid = new Set(cart.exclude_allergens);
  const ok = new Set(forHost.dishes.filter((d) => d.orderable && !d.allergens.some((a) => avoid.has(a))).map((d) => d.id));
  return { ...base, menu: forFriend.dishes.filter((d) => d.orderable && ok.has(d.id)).map((d) => ({ id: d.id, name: d.name, price: d.price, spice: d.spice_level, rating: d.rating })) };
}

export async function addToGroup(db: Db, friend: Caller & { name: string }, code: string, dishId: string, quantity: number, now = new Date()) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MOST_PER_ADD) throw new DomainError("INVALID_INPUT", `Add 1 to ${MOST_PER_ADD} at a time.`);
  const g = await findGroup(db, code, now);
  const seen = await viewGroup(db, friend, code, now);
  if (!seen.restaurant) throw new DomainError("CART_EMPTY", `${seen.host} has not picked a restaurant yet.`, "Wait until they add the first dish.");
  // One message for both cases, so a friend cannot work out the host's allergies.
  const refuse = () => new DomainError("DIET_BLOCKED", "That dish does not suit both of you.", "Pick another one from the list.");
  if (!seen.menu.some((d) => d.id === dishId)) throw refuse();
  const friends = await db.selectDistinct({ id: groupItems.userId }).from(groupItems).where(eq(groupItems.code, g.code));
  if (friends.length >= MOST_FRIENDS && !friends.some((f) => f.id === friend.userId)) throw new DomainError("RATE_LIMITED", `A group can have ${MOST_FRIENDS} friends.`);
  try {
    await addToCart(db, await hostOf(db, g), { dishId, quantity });
  } catch (err) {
    if (err instanceof DomainError && ["DIET_BLOCKED", "ALLERGEN_BLOCKED", "ALLERGEN_UNVERIFIED"].includes(err.code)) throw refuse();
    throw err;
  }
  await db.insert(groupItems).values({ code: g.code, userId: friend.userId, name: firstName(friend.name), dishId, quantity });
  return viewGroup(db, friend, code, now);
}
