import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { CATEGORIES, DISHES, INGREDIENTS, INGREDIENT_ALIASES } from "../../data/ontology";
import { CITY_CENTRES, DATASET_ALLERGENS } from "../core/constants";
import type { Db } from "./client";
import * as t from "./schema";

const RestaurantRow = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.enum(Object.keys(CITY_CENTRES) as [keyof typeof CITY_CENTRES]),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const DishRow = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string(),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  // The dataset README says 1 to 5, but the data also uses 0.
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(DATASET_ALLERGENS)),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export function loadDataset(dir = "twiggy_genie_v1") {
  const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
  return { restaurants: z.array(RestaurantRow).parse(read("restaurants.json")), dishes: z.array(DishRow).parse(read("dishes.json")) };
}

/** "Masala Dosa (Large)" -> "Masala Dosa". "(Coastal)" is part of a real name, so it stays. */
export const baseDishName = (name: string) => name.replace(/ \((Combo|Large|Regular|Special)\)$/, "");

export function derivedAllergens(baseName: string): string[] {
  const found = (DISHES[baseName]?.contains ?? []).map((i) => INGREDIENTS[i]).filter((a): a is string => !!a);
  return [...new Set(found)].sort();
}

function ontologyRows() {
  const concepts: (typeof t.concepts.$inferInsert)[] = [];
  const aliases: (typeof t.conceptAliases.$inferInsert)[] = [];
  const edges: (typeof t.conceptEdges.$inferInsert)[] = [];
  const edge = (fromId: string, relation: "is_a" | "contains" | "has_allergen", toId: string) =>
    edges.push({ fromId, relation, toId, source: "manual-review", certified: true });

  for (const a of new Set(Object.values(INGREDIENTS).filter((x): x is string => !!x))) {
    concepts.push({ id: `allergen:${a}`, kind: "allergen", label: a });
  }
  for (const [id, allergen] of Object.entries(INGREDIENTS)) {
    concepts.push({ id: `ingredient:${id}`, kind: "ingredient", label: id });
    if (allergen) edge(`ingredient:${id}`, "has_allergen", `allergen:${allergen}`);
    for (const alias of INGREDIENT_ALIASES[id] ?? []) aliases.push({ alias, conceptId: `ingredient:${id}` });
  }
  for (const [id, c] of Object.entries(CATEGORIES)) {
    concepts.push({ id: `category:${id}`, kind: "category", label: id });
    for (const alias of c.aliases) aliases.push({ alias, conceptId: `category:${id}` });
  }
  for (const [name, d] of Object.entries(DISHES)) {
    const id = `dish:${name}`;
    concepts.push({ id, kind: "dish", label: name });
    for (const alias of new Set([name.toLowerCase(), ...(d.aliases ?? [])])) aliases.push({ alias, conceptId: id });
    for (const parent of d.is_a ?? []) edge(id, "is_a", `category:${parent}`);
    for (const ingredient of d.contains ?? []) edge(id, "contains", `ingredient:${ingredient}`);
  }
  return { concepts, aliases, edges };
}

const chunks = <T>(rows: T[], size = 500) =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));

/** Safe to run again: it updates rows in place and never touches user data. */
export async function importCatalogue(db: Db, data = loadDataset()) {
  const { concepts, aliases, edges } = ontologyRows();
  const x = (column: string) => sql.raw(`excluded.${column}`);

  await db.transaction(async (tx) => {
    for (const part of chunks(data.restaurants)) {
      await tx
        .insert(t.restaurants)
        .values(part.map((r) => ({ ...r, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band })))
        .onConflictDoUpdate({
          target: t.restaurants.id,
          set: {
            name: x("name"), city: x("city"), cuisine: x("cuisine"), description: x("description"), lat: x("lat"), lng: x("lng"),
            rating: x("rating"), openHours: x("open_hours"), isOpen: x("is_open"), priceBand: x("price_band"),
          },
        });
    }
    for (const part of chunks(data.dishes)) {
      await tx
        .insert(t.dishes)
        .values(
          part.map((d) => ({
            id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level, allergens: d.allergens, derivedAllergens: derivedAllergens(baseDishName(d.name)),
            ontologyReviewed: baseDishName(d.name) in DISHES, price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
          })),
        )
        .onConflictDoUpdate({
          target: t.dishes.id,
          set: {
            restaurantId: x("restaurant_id"), name: x("name"), vegType: x("veg_type"), jainFriendly: x("jain_friendly"),
            spiceLevel: x("spice_level"), allergens: x("allergens"), derivedAllergens: x("derived_allergens"),
            ontologyReviewed: x("ontology_reviewed"), price: x("price"), prepMinutes: x("prep_minutes"), rating: x("rating"),
          },
        });
    }

    await tx.delete(t.concepts); // aliases, edges and dish links cascade
    await tx.insert(t.concepts).values(concepts);
    await tx.insert(t.conceptAliases).values(aliases);
    await tx.insert(t.conceptEdges).values(edges);
    const links = data.dishes
      .filter((d) => baseDishName(d.name) in DISHES)
      .map((d) => ({ dishId: d.id, conceptId: `dish:${baseDishName(d.name)}` }));
    for (const part of chunks(links)) await tx.insert(t.dishConcepts).values(part);
  });
  return { restaurants: data.restaurants.length, dishes: data.dishes.length, concepts: concepts.length };
}
