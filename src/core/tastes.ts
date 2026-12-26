import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { concepts, feedback, orderItems, tastes } from "@/db/schema";
import { parseQuery } from "./search";

/** Likes and dislikes a person asked us to remember. They only change the order of results, never what is safe. */

export type Tastes = { liked: string[]; disliked: string[]; /** Dish ids from orders they gave 1 or 2 stars. */ badDishes: string[] };
const MOST_TASTES = 30;

export async function loadTastes(db: Db, userId: string): Promise<Tastes> {
  const [rows, rated] = await Promise.all([
    db.select().from(tastes).where(eq(tastes.userId, userId)),
    db.selectDistinctOn([orderItems.dishId], { dishId: orderItems.dishId, stars: feedback.stars }).from(feedback).innerJoin(orderItems, eq(orderItems.orderId, feedback.orderId))
      .where(and(eq(feedback.userId, userId), isNotNull(feedback.stars))).orderBy(orderItems.dishId, desc(feedback.updatedAt)),
  ]);
  // Only the newest rating of a dish counts, so a better meal later makes up for a bad one.
  return { badDishes: rated.filter((r) => r.stars! <= 2).map((r) => r.dishId), liked: rows.filter((r) => r.liking === "like").map((r) => r.conceptId), disliked: rows.filter((r) => r.liking === "dislike").map((r) => r.conceptId) };
}

export const listTastes = (db: Db, userId: string) =>
  db.select({ id: tastes.conceptId, label: concepts.label, liking: tastes.liking }).from(tastes).innerJoin(concepts, eq(concepts.id, tastes.conceptId)).where(eq(tastes.userId, userId)).orderBy(concepts.label);

/** Saves dictionary entries, not text, so nothing stored can act as an instruction. Returns what it understood. */
export async function rememberTaste(db: Db, userId: string, words: string, liking: "like" | "dislike"): Promise<string[]> {
  const ids = [...new Set((await parseQuery(db, words)).groups.flat())];
  if (!ids.length || (await db.$count(tastes, eq(tastes.userId, userId))) + ids.length > MOST_TASTES) return [];
  await db.insert(tastes).values(ids.map((conceptId) => ({ userId, conceptId, liking }))).onConflictDoUpdate({ target: [tastes.userId, tastes.conceptId], set: { liking } });
  return (await db.select({ label: concepts.label }).from(concepts).where(inArray(concepts.id, ids))).map((c) => c.label.toLowerCase());
}

/** Forgets the tastes these words name, or all of them. Returns what was removed. */
export async function forgetTaste(db: Db, userId: string, words?: string): Promise<string[]> {
  const saved = await listTastes(db, userId);
  const ids = words === undefined ? null : new Set((await parseQuery(db, words)).groups.flat());
  const gone = saved.filter((s) => !ids || ids.has(s.id));
  for (const g of gone) await forgetTastes(db, userId, g.id);
  return gone.map((g) => g.label.toLowerCase());
}

export const forgetTastes = (db: Db, userId: string, conceptId?: string) =>
  db.delete(tastes).where(and(eq(tastes.userId, userId), conceptId ? eq(tastes.conceptId, conceptId) : undefined));
