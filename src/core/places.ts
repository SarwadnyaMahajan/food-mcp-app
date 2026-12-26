import { asc, desc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { restaurants } from "@/db/schema";
import { cached } from "./cached";

export type Place = { id: string; name: string; cuisine: string; rating: number; open: boolean };

/** Every restaurant in one city, open ones and the best rated first. The cart and the order check again whether a kitchen is open. */
export const placesIn = cached<Place[]>(60_000, (db: Db, city) =>
  db.select({ id: restaurants.id, name: restaurants.name, cuisine: restaurants.cuisine, rating: restaurants.rating, open: restaurants.isOpen })
    .from(restaurants).where(eq(restaurants.city, city)).orderBy(desc(restaurants.isOpen), desc(restaurants.rating), asc(restaurants.id)));

/**
 * Finds restaurants named in a message. People leave out the number in "Urban Junction 109", and names such as
 * "Sweet Corner" or "Dosa Junction" contain food words, so names are looked for before anything reads the food.
 * `rest` is the message without the name.
 */
export function namedPlaces(text: string, places: Place[]): { found: Place[]; rest: string } {
  const plain = ` ${text.toLowerCase().replace(/'s\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const full = places.filter((p) => plain.includes(` ${p.name.toLowerCase()} `));
  const short = (p: Place) => p.name.toLowerCase().replace(/ \d+$/, "");
  // A number that belongs to no restaurant here means another one, so "Urban Junction 7" is not a match for 109.
  const found = full.length ? full : places.filter((p) => plain.includes(` ${short(p)} `) && !new RegExp(` ${short(p)} \\d`).test(plain));
  if (!found.length) return { found, rest: text };
  const names = new Set(found.map((p) => (full.length ? p.name.toLowerCase() : short(p))));
  return { found, rest: [...names].reduce((t, name) => t.replaceAll(` ${name} `, " "), plain).trim() };
}
