import type { Db } from "@/db/client";
import { usualOrder } from "./history";
import { searchRestaurants } from "./search";
import { loadTastes } from "./tastes";
import type { Caller } from "./tokens";

/** Ideas for right now: the person's usual, and dishes that suit the hour. Every dish passes the normal safety search. */

const MEALS = [
  { from: 5, meal: "breakfast", queries: ["breakfast", "light meal"] },
  { from: 11, meal: "lunch", queries: ["thali", "light meal", "rice"] },
  { from: 16, meal: "an evening snack", queries: ["snack", "breakfast"] },
  { from: 19, meal: "dinner", queries: ["biryani", "curry", "noodles"] },
  { from: 23, meal: "a late bite", queries: ["dessert", "snack"] },
];
const HOW_MANY = 3;

/** By the clock in India, wherever the server runs. */
export function mealAt(now: Date) {
  const hour = (now.getUTCHours() + 5 + (now.getUTCMinutes() >= 30 ? 1 : 0)) % 24;
  return MEALS.findLast((m) => hour >= m.from) ?? MEALS.at(-1)!;
}

const plainName = (name: string) => name.replace(/ \((?:Combo|Large|Regular|Special)\)$/, "");

export async function suggestNow(db: Db, caller: Caller, now = new Date()) {
  const { meal, queries } = mealAt(now);
  const [tastes, usual] = await Promise.all([loadTastes(db, caller.userId), usualOrder(db, caller.userId, {}, now)]);
  const dishes = new Map<string, { name: string; price: number; eta_minutes: number }>();
  for (const query of queries) {
    if (dishes.size >= HOW_MANY) break;
    const found = await searchRestaurants(db, caller.profile, { query, tastes });
    if (!found.exact_match) continue;
    for (const d of found.restaurants.flatMap((r) => r.dishes).sort((a, b) => b.rating - a.rating)) {
      const name = plainName(d.name);
      if (dishes.size < HOW_MANY && !dishes.has(name)) dishes.set(name, { name, price: d.price, eta_minutes: d.eta_minutes });
    }
  }
  return {
    meal,
    usual: usual && { restaurant: usual.restaurant, items: usual.items.map((i) => `${i.quantity} × ${i.name}`) },
    dishes: [...dishes.values()],
  };
}
