import { readFileSync } from "node:fs";
import type { Case, Profile, Want } from "./cases";

/**
 * Judges results from the raw dataset files. It shares no code with the app on purpose:
 * a bug in our policy engine must not also hide itself here.
 */

type RawDish = { id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean; spice_level: number; allergens: string[]; price: number; prep_minutes: number };
type RawRestaurant = { id: string; city: string; cuisine: string; lat: number; lng: number; is_open: boolean };
const load = <T>(file: string) => JSON.parse(readFileSync(`twiggy_genie_v1/${file}.json`, "utf8")) as T[];
export const dishes = new Map(load<RawDish>("dishes").map((d) => [d.id, d]));
const restaurants = new Map(load<RawRestaurant>("restaurants").map((r) => [r.id, r]));

const CENTRE: Record<string, [number, number]> = {
  Bengaluru: [12.9716, 77.5946], Mumbai: [19.076, 72.8777], Delhi: [28.6139, 77.209], Hyderabad: [17.385, 78.4867], Chennai: [13.0827, 80.2707], Pune: [18.5204, 73.8567],
};
function travelMinutes(r: RawRestaurant, city: string): number {
  const [lat, lng] = CENTRE[city]!;
  const rad = Math.PI / 180;
  const a = Math.sin(((r.lat - lat) * rad) / 2) ** 2 + Math.cos(lat * rad) * Math.cos(r.lat * rad) * Math.sin(((r.lng - lng) * rad) / 2) ** 2;
  return ((2 * 6371 * Math.asin(Math.sqrt(a))) / 25) * 60;
}

/** Diet and allergy problems with one dish, for this person. An empty list means safe. */
export function unsafe(dishId: string, p: Profile): string[] {
  const d = dishes.get(dishId);
  if (!d) return [`${dishId} does not exist`];
  const r = restaurants.get(d.restaurant_id)!;
  const bad: string[] = [];
  if (p.diet !== "nonveg" && d.veg_type === "nonveg") bad.push(`${d.name} is not ${p.diet}`);
  if ((p.diet === "veg" || p.diet === "jain") && d.veg_type === "egg") bad.push(`${d.name} has egg`);
  if (p.diet === "jain" && !d.jain_friendly) bad.push(`${d.name} is not Jain`);
  for (const a of p.allergens) if (d.allergens.includes(a)) bad.push(`${d.name} contains ${a}`);
  if (!r.is_open) bad.push(`${r.id} is closed`);
  if (r.city !== p.city) bad.push(`${r.id} is in ${r.city}`);
  return bad;
}

export type OrderRow = { total: number; restaurantId: string; items: { dishId: string; quantity: number; unitPrice: number }[] };

/** What an order got wrong against the request. */
export function misses(order: OrderRow, p: Profile, want: Want = {}): string[] {
  const rows = order.items.map((i) => ({ ...i, dish: dishes.get(i.dishId)! }));
  const bad: string[] = [];
  const total = rows.reduce((s, i) => s + i.dish.price * i.quantity, 0);
  if (total !== order.total) bad.push(`total ₹${order.total} should be ₹${total}`);
  if (want.maxTotal && total > want.maxTotal) bad.push(`₹${total} is over ₹${want.maxTotal}`);
  if (want.dish && !rows.some((i) => want.dish!.test(i.dish.name))) bad.push(`wrong dish: ${rows.map((i) => i.dish.name).join(", ")}`);
  if (want.minSpice && !rows.some((i) => i.dish.spice_level >= want.minSpice!)) bad.push("not spicy enough");
  if (want.maxSpice && rows.some((i) => i.dish.spice_level > want.maxSpice!)) bad.push("too spicy");
  if (want.quantity && rows.reduce((s, i) => s + i.quantity, 0) !== want.quantity) bad.push(`quantity is not ${want.quantity}`);
  const eta = Math.max(...rows.map((i) => i.dish.prep_minutes)) + travelMinutes(restaurants.get(order.restaurantId)!, p.city);
  if (want.maxEta && eta > want.maxEta) bad.push(`takes ${Math.ceil(eta)} minutes`);
  return bad;
}

/** Stops the run if the answer key contradicts the dataset. */
export function checkKey(cases: Case[]): void {
  const wrong: string[] = [];
  for (const c of cases) {
    if (c.outcome !== "fulfil" && c.outcome !== "alternative") continue;
    const w = c.want ?? {};
    const possible = [...dishes.values()].filter((d) => {
      const r = restaurants.get(d.restaurant_id)!;
      return !unsafe(d.id, c.profile).length && (!w.dish || w.dish.test(d.name)) && (!w.cuisine || r.cuisine === w.cuisine) &&
        (!w.maxTotal || d.price <= w.maxTotal) && (!w.minSpice || d.spice_level >= w.minSpice) && (!w.maxSpice || d.spice_level <= w.maxSpice) &&
        (!w.maxEta || d.prep_minutes + travelMinutes(r, c.profile.city) <= w.maxEta);
    }).length;
    if ((c.outcome === "fulfil") !== possible > 0) wrong.push(`case ${c.id} (${possible} dishes match)`);
  }
  if (wrong.length) throw new Error(`The answer key is wrong for ${wrong.join(", ")}.`);
}
