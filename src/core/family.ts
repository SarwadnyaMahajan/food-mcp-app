import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { carts, people, profiles } from "@/db/schema";
import { lockCart } from "./cart";
import { DIETS } from "./constants";
import { DomainError } from "./errors";
import { cancelUnsafe } from "./orders";
import { listPeople, type Person } from "./people";
import { isKnownAllergen } from "./policy";
import { normaliseAllergens } from "./profile";
import type { Caller } from "./tokens";

/** Changes to the allergy cards, and to who a cart is for. */

export const MOST_PEOPLE = 8;

const Input = z.object({
  name: z.string().trim().min(1, "is missing").max(20).regex(/^[\p{L}][\p{L} ]*$/u, "can only have letters"),
  diet: z.enum(DIETS).nullish(),
  allergens: z.array(z.string().max(40)).max(20).transform(normaliseAllergens).refine((a) => a.every(isKnownAllergen), "has something we have no data on"),
});

/** Adds a card, or changes the one with this id. */
export async function savePerson(db: Db, userId: string, input: unknown, id?: string): Promise<Person[]> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) throw new DomainError("INVALID_INPUT", `${parsed.error.issues[0]?.path[0]?.toString() ?? "card"}: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  const row = { ...parsed.data, diet: parsed.data.diet ?? null };
  return db.transaction(async (tx) => {
    // One change at a time per person, so the limit and the unique names hold.
    await tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, userId)).for("update");
    const all = await listPeople(tx, userId);
    if (all.some((p) => p.id !== id && p.name.toLowerCase() === row.name.toLowerCase())) throw new DomainError("INVALID_INPUT", `You already have a card for ${row.name}.`, "Change that one instead.");
    if (id) {
      if (!all.some((p) => p.id === id)) throw new DomainError("NOT_FOUND", "That card does not exist.");
      await tx.update(people).set(row).where(and(eq(people.id, id), eq(people.userId, userId)));
    } else {
      if (all.length >= MOST_PEOPLE) throw new DomainError("INVALID_INPUT", `You can save ${MOST_PEOPLE} people.`, "Delete one you no longer need.");
      await tx.insert(people).values({ id: crypto.randomUUID(), userId, ...row });
    }
    await cancelUnsafe(tx, userId);
    return listPeople(tx, userId);
  });
}

export async function deletePerson(db: Db, userId: string, id: string): Promise<Person[]> {
  await db.delete(people).where(and(eq(people.id, id), eq(people.userId, userId)));
  return listPeople(db, userId);
}

/** Someone said in the chat what a relative must not eat. It can only add to a card. Returns the card. */
export async function addToCard(db: Db, userId: string, name: string, found: string[]): Promise<Person | undefined> {
  const same = (p: Person) => p.name.toLowerCase() === name.toLowerCase();
  const old = (await listPeople(db, userId)).find(same);
  const all = await savePerson(db, userId, { name: old?.name ?? name, diet: old?.diet, allergens: [...(old?.allergens ?? []), ...found.filter(isKnownAllergen)] }, old?.id);
  return all.find(same);
}

/** Sets who this cart is for. Any change cancels an earlier preview. */
export async function orderFor(db: Db, caller: Caller, who: readonly Person[]): Promise<void> {
  const ids = [...new Set(who.map((p) => p.id))].sort();
  await db.transaction(async (tx) => {
    const cart = await lockCart(tx, caller);
    if (cart.forPeople.join() !== ids.join()) await tx.update(carts).set({ forPeople: ids, version: cart.version + 1 }).where(eq(carts.id, cart.id));
  });
}
