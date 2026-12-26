import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { profiles } from "@/db/schema";
import { cancelUnsafe } from "./orders";
import { isKnownAllergen } from "./policy";

/**
 * Keeps an allergy someone told Genie about, so nobody has to say it twice. It can only add. Taking one away is done by hand
 * in the profile. An order planned for later is checked again too. Words we have no data on are refused, because they would block every dish for good.
 */
export async function saveAllergies(db: Db, userId: string, found: string[]): Promise<{ all: string[]; cancelled: string[] }> {
  return db.transaction(async (tx) => {
    const [p] = await tx.select({ allergens: profiles.allergens }).from(profiles).where(eq(profiles.userId, userId)).for("update");
    const all = [...new Set([...(p?.allergens ?? []), ...found.filter(isKnownAllergen)])].sort();
    await tx.update(profiles).set({ allergens: all }).where(eq(profiles.userId, userId));
    return { all, cancelled: await cancelUnsafe(tx, userId) };
  });
}
