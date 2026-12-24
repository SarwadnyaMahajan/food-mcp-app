import { importCatalogue } from "@/db/catalogue";
import { connectEmbedded } from "@/db/client";
import { CITY_CENTRES, type City, type Diet } from "@/core/constants";
import type { Profile } from "@/core/profile";

/** A real Postgres in memory, migrated and loaded with the official dataset. */
export async function seededDb() {
  const connection = await connectEmbedded();
  await connection.migrate();
  await importCatalogue(connection.db);
  return connection;
}

export const profile = (diet: Diet, city: City = "Bengaluru", allergens: string[] = [], budget = 500): Profile => ({
  diet, city, allergens, budget, ...CITY_CENTRES[city],
});
