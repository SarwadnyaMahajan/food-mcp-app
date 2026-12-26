import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db, Tx } from "@/db/client";
import { addresses, carts, profiles } from "@/db/schema";
import { CITY_CENTRES, type City } from "./constants";
import { DomainError } from "./errors";
import { normaliseCity } from "./profile";

export const MOST_ADDRESSES = 10;
export const MOST_NOTE = 140;
/** The address in the profile. It always exists, and is where food goes unless a chat says otherwise. */
export const MAIN = "main";

export type SavedAddress = { id: string; label: string; address: string; city: string; recipient: string; phone: string };

const text = (max: number) => z.string().trim().max(max);
const Input = z.object({
  label: text(20).min(1, "needs a name").regex(/^[\p{L}][\p{L} ]*$/u, "can only have letters"),
  address: text(200).min(3, "is too short"),
  city: z.string().max(60),
  /** Who receives it, when that is somebody else. */
  recipient: text(60).nullish(),
  phone: z.string().trim().regex(/^(?:\+?[\d -]{10,16})?$/, "must have 10 digits").transform((p) => p.replace(/[ -]/g, "")).refine((p) => !p || /^(?:\+?91|0)?[6-9]\d{9}$/.test(p), "is not an Indian mobile number").nullish(),
});

function parse(input: unknown) {
  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new DomainError("INVALID_INPUT", `${issue?.path.join(".") || "address"}: ${issue?.message ?? "invalid"}`);
  }
  const { recipient, phone, ...rest } = parsed.data;
  if (recipient && !phone) throw new DomainError("INVALID_INPUT", "phone: add their number, so the rider can call them");
  const city = normaliseCity(rest.city);
  return { ...rest, city, ...CITY_CENTRES[city], recipient: recipient ?? "", phone: phone ?? "" };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function listAddresses(db: Db | Tx, userId: string): Promise<SavedAddress[]> {
  // One after the other, because this also runs inside transactions.
  const main = await db.select({ label: profiles.addressLabel, address: profiles.address, city: profiles.city }).from(profiles).where(eq(profiles.userId, userId));
  const more = await db.select({ id: addresses.id, label: addresses.label, address: addresses.address, city: addresses.city, recipient: addresses.recipient, phone: addresses.phone })
    .from(addresses).where(eq(addresses.userId, userId)).orderBy(asc(addresses.createdAt));
  return [...main.map((p) => ({ id: MAIN, label: p.label || "Main address", address: p.address, city: p.city, recipient: "", phone: "" })), ...more];
}

/** Adds an address, or changes the one with this id. */
export async function saveAddress(db: Db, userId: string, input: unknown, id?: string): Promise<SavedAddress[]> {
  const row = parse(input);
  return db.transaction(async (tx) => {
    // One change at a time per person, so the limit and the unique names hold.
    await tx.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, userId)).for("update");
    const all = await listAddresses(tx, userId);
    if (all.some((a) => a.id !== id && same(a.label, row.label))) throw new DomainError("INVALID_INPUT", `You already have an address called ${row.label}.`, "Give this one another name.");
    if (id) {
      const changed = await tx.update(addresses).set(row).where(and(eq(addresses.id, id), eq(addresses.userId, userId))).returning({ id: addresses.id });
      if (!changed.length) throw new DomainError("NOT_FOUND", "That address does not exist.");
    } else {
      if (all.length >= MOST_ADDRESSES) throw new DomainError("INVALID_INPUT", `You can save ${MOST_ADDRESSES} addresses.`, "Delete one you no longer use.");
      await tx.insert(addresses).values({ id: crypto.randomUUID(), userId, ...row });
    }
    return listAddresses(tx, userId);
  });
}

/** Carts that used it go back to the main address, which changes them, so an open bill has to be shown again. */
export async function deleteAddress(db: Db, userId: string, id: string): Promise<SavedAddress[]> {
  await db.delete(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, userId)));
  return listAddresses(db, userId);
}

type Point = { city: City; lat: number; lng: number };
/** Where one cart goes, when that is not the main address. */
export async function chosenAddress(db: Db | Tx, cartId: string, userId: string) {
  const [a] = await db
    .select({ label: addresses.label, address: addresses.address, city: addresses.city, lat: addresses.lat, lng: addresses.lng, recipient: addresses.recipient, phone: addresses.phone })
    .from(carts).innerJoin(addresses, eq(addresses.id, carts.addressId))
    .where(and(eq(carts.id, cartId), eq(carts.userId, userId), eq(addresses.userId, userId)));
  return a && { ...a, city: a.city as City };
}

/** The same person, ordering to the address chosen for this cart. Search, times and the delivery area all follow it. */
export async function atChosenAddress<C extends { userId: string; chatId?: string; profile: Point }>(db: Db | Tx, caller: C): Promise<C> {
  const a = await chosenAddress(db, caller.chatId ?? caller.userId, caller.userId);
  return a ? { ...caller, profile: { ...caller.profile, city: a.city, lat: a.lat, lng: a.lng } } : caller;
}

/** Finds a saved address by its name. The error lists the names, never the addresses. */
export async function addressByLabel(db: Db | Tx, userId: string, label: string): Promise<SavedAddress> {
  const all = await listAddresses(db, userId);
  const found = all.find((a) => same(a.label, label));
  if (!found) throw new DomainError("NOT_FOUND", `There is no saved address called "${label}".`, `Saved: ${all.map((a) => a.label).join(", ")}. The user can add more on the website.`);
  return found;
}
