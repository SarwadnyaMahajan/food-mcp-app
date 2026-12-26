import { and, desc, eq, gte, ilike, inArray, lt, ne, type SQL } from "drizzle-orm";
import type { Db } from "@/db/client";
import { orderItems, orders } from "@/db/schema";

/** Questions about a person's own past orders. The user id always comes from the session, never from the question. */

export const MEASURES = ["list", "count", "spend", "top_dishes", "top_restaurants"] as const;
export const PERIODS = ["today", "yesterday", "this_week", "last_week", "this_month", "last_month", "all"] as const;
export type Period = (typeof PERIODS)[number];
export type HistoryQuestion = { measure: (typeof MEASURES)[number]; period?: Period; restaurant?: string; dish?: string };
export type PastOrder = { id: string; restaurantId: string; restaurant: string; total: number; placedAt: Date; items: { dishId: string; name: string; quantity: number }[] };

const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;
const MOST_ORDERS = 500;
const HALF_LIFE_DAYS = 30;

/** Start and end of a period on an Indian calendar. Weeks start on Monday. */
export function periodRange(period: Period, now = new Date()): [Date | null, Date | null] {
  const local = new Date(now.getTime() + IST);
  const at = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d) - IST);
  const [y, m, d] = [local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()];
  const monday = d - ((local.getUTCDay() + 6) % 7);
  switch (period) {
    case "today": return [at(y, m, d), null];
    case "yesterday": return [at(y, m, d - 1), at(y, m, d)];
    case "this_week": return [at(y, m, monday), null];
    case "last_week": return [at(y, m, monday - 7), at(y, m, monday)];
    case "this_month": return [at(y, m, 1), null];
    case "last_month": return [at(y, m - 1, 1), at(y, m, 1)];
    case "all": return [null, null];
  }
}

const like = (word: string) => `%${word.trim().slice(0, 60).replace(/[\\%_]/g, "\\$&")}%`;

/** Newest first. Cancelled orders do not count. */
export async function pastOrders(db: Db, userId: string, q: Omit<HistoryQuestion, "measure"> = {}, now = new Date(), most = MOST_ORDERS): Promise<PastOrder[]> {
  const [from, to] = periodRange(q.period ?? "all", now);
  const where: SQL[] = [eq(orders.userId, userId), ne(orders.status, "CANCELLED")];
  if (from) where.push(gte(orders.placedAt, from));
  if (to) where.push(lt(orders.placedAt, to));
  if (q.restaurant) where.push(ilike(orders.restaurantName, like(q.restaurant)));
  const rows = await db.select().from(orders).where(and(...where)).orderBy(desc(orders.placedAt), desc(orders.id)).limit(most);
  if (!rows.length) return [];
  const lines = await db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((r) => r.id)));
  const found = rows.map((o) => ({
    id: o.id, restaurantId: o.restaurantId, restaurant: o.restaurantName, total: o.total, placedAt: o.placedAt,
    items: lines.filter((l) => l.orderId === o.id).map((l) => ({ dishId: l.dishId, name: l.name, quantity: l.quantity })),
  }));
  const dish = q.dish?.trim().toLowerCase();
  return dish ? found.filter((o) => o.items.some((i) => i.name.toLowerCase().includes(dish))) : found;
}

/** A short list for assistants, for "what did I order before?". */
export async function recentOrders(db: Db, userId: string, except: string) {
  const past = await pastOrders(db, userId, {}, new Date(), 6);
  return past.filter((o) => o.id !== except).slice(0, 5).map((o) => ({ order_id: o.id, restaurant: o.restaurant, items: o.items.map((i) => `${i.quantity} × ${i.name}`), total: o.total, placed_at: o.placedAt.toISOString() }));
}

export type Usual = PastOrder & { times: number };

/** The set of dishes ordered most often, with recent orders counting more. The newest one of that set is returned. */
export async function usualOrder(db: Db, userId: string, q: { restaurant?: string; last?: boolean } = {}, now = new Date()): Promise<Usual | null> {
  const past = await pastOrders(db, userId, { restaurant: q.restaurant }, now);
  if (q.last) return past[0] ? { ...past[0], times: 1 } : null;
  const sets = new Map<string, { newest: PastOrder; times: number; score: number }>();
  for (const o of past) {
    const key = [o.restaurantId, ...o.items.map((i) => i.dishId).sort()].join(" ");
    const set = sets.get(key) ?? { newest: o, times: 0, score: 0 };
    set.times++;
    set.score += 0.5 ** ((now.getTime() - o.placedAt.getTime()) / DAY / HALF_LIFE_DAYS);
    sets.set(key, set);
  }
  const best = [...sets.values()].sort((a, b) => b.score - a.score)[0];
  return best ? { ...best.newest, times: best.times } : null;
}

const PERIOD_WORDS: Record<Period, string> = { today: "today", yesterday: "yesterday", this_week: "this week", last_week: "last week", this_month: "this month", last_month: "last month", all: "so far" };
const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** Answers in words written by code, so no number is ever made up. */
export async function answerHistory(db: Db, userId: string, q: HistoryQuestion, now = new Date()): Promise<string> {
  const past = await pastOrders(db, userId, q, now);
  const when = PERIOD_WORDS[q.period ?? "all"];
  const about = `${q.dish ? ` with ${q.dish}` : ""}${q.restaurant ? ` from ${past[0]?.restaurant ?? q.restaurant}` : ""}`;
  if (!past.length) return `I found no orders${about} ${when}.`;
  const n = `${past.length} ${past.length === 1 ? "order" : "orders"}`;
  const top = (names: [string, number][]) => {
    const count = new Map<string, number>();
    for (const [name, by] of names) count.set(name, (count.get(name) ?? 0) + by);
    return [...count].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, times]) => `${name} (${times})`).join(", ");
  };
  switch (q.measure) {
    case "count": return `You placed ${n}${about} ${when}.`;
    case "spend": return `You spent ₹${past.reduce((s, o) => s + o.total, 0).toLocaleString("en-IN")} on ${n}${about} ${when}.`;
    case "top_dishes": return `Your most ordered dishes ${when}: ${top(past.flatMap((o) => o.items.map((i): [string, number] => [i.name.replace(/ \((Combo|Large|Regular|Special)\)$/, ""), i.quantity])))}.`;
    case "top_restaurants": return `Your most used restaurants ${when}: ${top(past.map((o) => [o.restaurant, 1]))}.`;
    case "list": {
      const shown = past.slice(0, 5).map((o) => `${day.format(o.placedAt)}: ${o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} from ${o.restaurant}, ₹${o.total}`);
      return `${past.length > 5 ? `Your last 5 of ${n}` : `You placed ${n}`}${about} ${when}. ${shown.join(". ")}.`;
    }
  }
}
