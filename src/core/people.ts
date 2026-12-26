import { and, asc, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "@/db/client";
import { carts, people } from "@/db/schema";
import { atChosenAddress } from "./addresses";
import type { Diet } from "./constants";
import { DomainError } from "./errors";
import type { Profile } from "./profile";

/** Allergy cards for people someone often orders for. A card only ever adds rules on top of the account's own. */

export type Person = { id: string; name: string; diet: Diet | null; allergens: string[] };

/** From the freest to the strictest. Whatever a stricter diet allows, the ones before it allow too. */
const STRICTER: Diet[] = ["nonveg", "eggetarian", "veg", "jain"];

/** The rules when all of them eat: the strictest diet, and every allergy. */
export function tighten<P extends { diet: Diet; allergens: string[] }>(own: P, eaters: readonly Pick<Person, "diet" | "allergens">[]): P {
  const diet = eaters.reduce<Diet>((d, e) => (e.diet && STRICTER.indexOf(e.diet) > STRICTER.indexOf(d) ? e.diet : d), own.diet);
  return { ...own, diet, allergens: [...new Set([...own.allergens, ...eaters.flatMap((e) => e.allergens)])].sort() };
}

const columns = { id: people.id, name: people.name, diet: people.diet, allergens: people.allergens };
export const listPeople = (db: Db | Tx, userId: string): Promise<Person[]> => db.select(columns).from(people).where(eq(people.userId, userId)).orderBy(asc(people.createdAt), asc(people.id));

/** Who one cart is for, besides the account's owner. */
export const peopleOf = (db: Db | Tx, cartId: string, userId: string): Promise<Person[]> =>
  db.select(columns).from(carts).innerJoin(people, and(eq(people.userId, carts.userId), sql`${people.id} = any(${carts.forPeople})`))
    .where(and(eq(carts.id, cartId), eq(carts.userId, userId))).orderBy(asc(people.createdAt), asc(people.id));

/** The same person, with the address and the people of this cart. Search, menus and every check follow it. */
export async function forThisCart<C extends { userId: string; chatId?: string; profile: Profile }>(db: Db | Tx, caller: C): Promise<C> {
  const here = await atChosenAddress(db, caller);
  return { ...here, profile: tighten(here.profile, await peopleOf(db, caller.chatId ?? caller.userId, caller.userId)) };
}

/** Finds saved people by name. The error lists the names, never what is on their cards. */
export async function peopleByName(db: Db | Tx, userId: string, names: readonly string[]): Promise<Person[]> {
  const all = await listPeople(db, userId);
  return names.map((name) => {
    const found = all.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
    if (!found) throw new DomainError("NOT_FOUND", `There is no saved card for "${name}".`, all.length ? `Saved: ${all.map((p) => p.name).join(", ")}.` : "The user can add people on their profile page.");
    return found;
  });
}
