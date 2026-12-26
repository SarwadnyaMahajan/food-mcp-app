import { and, arrayOverlaps, asc, desc, eq, gte, ilike, inArray, lte, not, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/client";
import { conceptAliases, dishConcepts, dishes, restaurants } from "@/db/schema";
import { cached } from "./cached";
import { RIDER_KMH } from "./constants";
import { EARTH_RADIUS_KM, etaMinutes } from "./eta";
import { isAllowed, isKnownAllergen } from "./policy";
import { namedPlaces, placesIn } from "./places";
import { normaliseAllergens, type Profile } from "./profile";

export type SearchFilters = {
  query?: string;
  cuisine?: string;
  vegOnly?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  minSpice?: number;
  maxSpice?: number;
  excludeAllergens?: string[];
  /** Saved likes and dislikes. They change the order, never what is allowed. */
  tastes?: { liked: string[]; disliked: string[]; badDishes?: string[] };
};

/** Limits we may loosen to find a near miss, in this order. Diet, allergens and closed kitchens are never here. */
const RELAXABLE = ["max_price", "max_eta_minutes", "min_rating", "spice", "cuisine", "query"] as const;
type Relaxable = (typeof RELAXABLE)[number];

const DISHES_PER_RESTAURANT = 3;
/** When someone names the restaurant, they want to see more of it. */
const DISHES_WHEN_NAMED = 10;
const MAX_RESTAURANTS = 10;

const STOP_WORDS = new Set(
  "menu restaurant a an and any are at am be can dish dishes find food for from get give good have i i'm im in is it kuch khana like me meal my near of on one or order please some something that the to too under want with within you your best nice tasty chahiye mujhe".split(" "),
);
const NEGATIONS = new Set(["no", "without", "not", "bina", "except"]);

type ParsedQuery = {
  groups: string[][];
  excludedConcepts: string[];
  excludedAllergens: string[];
  words: string[];
  /** Things the user ruled out that our data cannot confirm, such as onion. */
  unchecked: string[];
  vegTypes?: ("veg" | "egg" | "nonveg")[];
  minSpice?: number;
  maxSpice?: number;
};

const emptyQuery = (): ParsedQuery => ({ groups: [], excludedConcepts: [], excludedAllergens: [], words: [], unchecked: [] });

/** The phrase as typed, then with a plural last word made singular: "paneer biryanis" -> "paneer biryani". */
const spellings = (words: string[]): string[] => {
  const phrase = words.join(" ");
  return /[^s]s$/.test(phrase) ? [phrase, phrase.slice(0, -1)] : [phrase];
};

/** The food dictionary's 146 words. They change only when the catalogue is loaded again. */
const aliasMap = cached(60_000, async (db) => {
  const map = new Map<string, string[]>();
  for (const row of await db.select().from(conceptAliases)) map.set(row.alias, [...(map.get(row.alias) ?? []), row.conceptId]);
  return map;
});

/** Turns free text into ontology concepts. The longest phrase wins, so "chicken biryani" is one dish, not two words. */
export async function parseQuery(db: Db, query: string): Promise<ParsedQuery> {
  const out = emptyQuery();
  const text = query.toLowerCase().slice(0, 200).replace(/non[\s-]?veg(etarian)?/g, "nonveg");
  const tokens = (text.match(/[\p{L}\p{N}'()]+/gu) ?? []).slice(0, 30);

  if (!tokens.length) return out;
  const byAlias = await aliasMap(db);

  let negated = false;
  for (let i = 0; i < tokens.length; ) {
    const token = tokens[i]!;
    if (NEGATIONS.has(token)) {
      negated = true;
      i++;
      continue;
    }
    let size = Math.min(4, tokens.length - i);
    const lookup = (n: number) => spellings(tokens.slice(i, i + n)).map((p) => byAlias.get(p)).find((x) => x);
    while (size > 0 && !lookup(size)) size--;
    const ids = size > 0 ? lookup(size) : undefined;

    if (negated) {
      // "no peanuts": exclude the allergen, and the matching food when we know one.
      // "no paneer" drops paneer dishes, not all dairy. A word we cannot check is reported, never ignored.
      const singular = token.replace(/s$/, "");
      const allergens = normaliseAllergens([token]).filter((a) => isKnownAllergen(a) && (!ids || a === singular));
      negated = !ids && STOP_WORDS.has(token);
      if (ids) out.excludedConcepts.push(...ids);
      out.excludedAllergens.push(...allergens);
      if (token === "spicy" || token === "teekha") out.maxSpice = 2;
      else if (!ids && !allergens.length && !negated) out.unchecked.push(token);
    } else if (ids) {
      out.groups.push(ids);
    } else if (token === "spicy" || token === "teekha") {
      out.minSpice = 3;
    } else if (token === "mild") {
      out.maxSpice = 2;
    } else if (token === "veg" || token === "vegetarian") {
      out.vegTypes = ["veg"];
    } else if (token === "nonveg") {
      out.vegTypes = ["nonveg"];
    } else if (!STOP_WORDS.has(token)) {
      out.words.push(token);
    }
    i += Math.max(1, size);
  }
  return out;
}

const likePattern = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

/** Dishes linked to any of these concepts, directly or through is_a / contains. */
const dishesWithConcepts = (ids: string[]) => sql`${dishes.id} in (
  with recursive tree(id) as (
    select unnest(array[${sql.join(ids.map((id) => sql`${id}`), sql`, `)}]::text[])
    union
    select e.from_id from concept_edges e join tree on e.to_id = tree.id where e.relation in ('is_a', 'contains')
  )
  select ${dishConcepts.dishId} from ${dishConcepts} join tree on tree.id = ${dishConcepts.conceptId}
)`;

function etaSql(profile: Profile): SQL<number> {
  const km = sql`2 * ${EARTH_RADIUS_KM}::float8 * asin(least(1, sqrt(
    power(sin(radians(${profile.lat}::float8 - ${restaurants.lat}) / 2), 2) +
    cos(radians(${restaurants.lat})) * cos(radians(${profile.lat}::float8)) *
    power(sin(radians(${profile.lng}::float8 - ${restaurants.lng}) / 2), 2))))`;
  return sql<number>`ceil(${dishes.prepMinutes} + ${km} / ${RIDER_KMH}::float8 * 60)::int`;
}

async function runSearch(db: Db, profile: Profile, filters: SearchFilters, parsed: ParsedQuery, relaxed: ReadonlySet<Relaxable>, named: string[]) {
  const eta = etaSql(profile);
  const excluded = [...new Set([...normaliseAllergens(filters.excludeAllergens ?? []), ...parsed.excludedAllergens])];
  const blocked = [...new Set([...profile.allergens, ...excluded])];
  const minSpice = filters.minSpice ?? parsed.minSpice;
  const maxSpice = filters.maxSpice ?? parsed.maxSpice;

  // Safety and location. These conditions are always applied.
  const where: (SQL | undefined)[] = [eq(restaurants.city, profile.city), eq(restaurants.isOpen, true)];
  if (profile.diet === "veg" || profile.diet === "jain" || filters.vegOnly) where.push(eq(dishes.vegType, "veg"));
  if (profile.diet === "jain") where.push(eq(dishes.jainFriendly, true));
  if (profile.diet === "eggetarian") where.push(inArray(dishes.vegType, ["veg", "egg"]));
  if (blocked.length) where.push(not(arrayOverlaps(dishes.allergens, blocked)), not(arrayOverlaps(dishes.derivedAllergens, blocked)));
  if (parsed.excludedConcepts.length) where.push(not(dishesWithConcepts(parsed.excludedConcepts)));
  if (parsed.vegTypes) where.push(inArray(dishes.vegType, parsed.vegTypes));

  // Preferences. These can be relaxed to find a near miss.
  if (filters.maxPrice !== undefined && !relaxed.has("max_price")) where.push(lte(dishes.price, filters.maxPrice));
  if (filters.maxEtaMinutes !== undefined && !relaxed.has("max_eta_minutes")) where.push(lte(eta, filters.maxEtaMinutes));
  if (filters.minRating !== undefined && !relaxed.has("min_rating")) where.push(gte(dishes.rating, filters.minRating));
  if (!relaxed.has("spice")) {
    if (minSpice !== undefined) where.push(gte(dishes.spiceLevel, minSpice));
    if (maxSpice !== undefined) where.push(lte(dishes.spiceLevel, maxSpice));
  }
  if (filters.cuisine && !relaxed.has("cuisine")) where.push(ilike(restaurants.cuisine, likePattern(filters.cuisine.trim().slice(0, 60))));
  const here = named.length > 0 && !relaxed.has("query");
  if (here) where.push(inArray(restaurants.id, named));
  if (!relaxed.has("query")) {
    for (const ids of parsed.groups) where.push(dishesWithConcepts(ids));
    for (const word of parsed.words) {
      const like = likePattern(word);
      where.push(or(ilike(dishes.name, like), ilike(restaurants.name, like), ilike(restaurants.cuisine, like)));
    }
  }

  const order = relaxed.has("max_eta_minutes") && !relaxed.has("max_price") ? "eta" : relaxed.has("max_price") ? "price" : "rating";
  const { liked = [], disliked = [], badDishes = [] } = filters.tastes ?? {};
  // 1 disliked, 0 neutral, -1 liked. A dish that is both counts as disliked.
  const taste = sql<number>`(case ${badDishes.length ? sql`when ${inArray(dishes.id, badDishes)} then 1` : sql``} ${disliked.length ? sql`when ${dishesWithConcepts(disliked)} then 1` : sql`when false then 1`} ${liked.length ? sql`when ${dishesWithConcepts(liked)} then -1` : sql``} else 0 end)`;
  const orderSql =
    order === "eta" ? sql`${eta} asc, ${dishes.id}` : order === "price" ? sql`${dishes.price} asc, ${dishes.id}` : sql`${taste} asc, ${dishes.rating} desc, ${dishes.price} asc, ${dishes.id}`;

  const ranked = db
    .select({
      dishId: dishes.id, dishName: sql<string>`${dishes.name}`.as("dish_name"), vegType: dishes.vegType, jainFriendly: dishes.jainFriendly,
      spiceLevel: dishes.spiceLevel, allergens: dishes.allergens, derivedAllergens: dishes.derivedAllergens,
      ontologyReviewed: dishes.ontologyReviewed, price: dishes.price, prepMinutes: dishes.prepMinutes,
      dishRating: sql<number>`${dishes.rating}`.as("dish_rating"),
      restaurantId: dishes.restaurantId, restaurantName: sql<string>`${restaurants.name}`.as("restaurant_name"), cuisine: restaurants.cuisine,
      restaurantRating: sql<number>`${restaurants.rating}`.as("restaurant_rating"), openHours: restaurants.openHours,
      lat: restaurants.lat, lng: restaurants.lng, eta: eta.as("eta"), taste: taste.as("taste"),
      position: sql<number>`row_number() over (partition by ${dishes.restaurantId} order by ${orderSql})`.as("position"),
    })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(...where))
    .as("ranked");

  const sort =
    order === "eta" ? [asc(ranked.eta)] : order === "price" ? [asc(ranked.price)] : [asc(ranked.taste), desc(ranked.dishRating), asc(ranked.price)];
  const rows = await db
    .select()
    .from(ranked)
    .where(lte(ranked.position, here ? DISHES_WHEN_NAMED : DISHES_PER_RESTAURANT))
    .orderBy(...sort, asc(ranked.dishId))
    .limit(MAX_RESTAURANTS * DISHES_PER_RESTAURANT);

  // SQL narrows the rows. The policy engine has the final say.
  return rows.filter((row) => isAllowed(profile, row, excluded));
}

export async function searchRestaurants(db: Db, profile: Profile, filters: SearchFilters = {}) {
  const { found, rest } = filters.query ? namedPlaces(filters.query.slice(0, 200), await placesIn(db, profile.city)) : { found: [], rest: "" };
  const named = found.map((p) => p.id);
  const parsed: ParsedQuery = rest ? await parseQuery(db, rest) : emptyQuery();

  const active = RELAXABLE.filter((r) => {
    switch (r) {
      case "max_price": return filters.maxPrice !== undefined;
      case "max_eta_minutes": return filters.maxEtaMinutes !== undefined;
      case "min_rating": return filters.minRating !== undefined;
      case "spice": return (filters.minSpice ?? filters.maxSpice ?? parsed.minSpice ?? parsed.maxSpice) !== undefined;
      case "cuisine": return !!filters.cuisine;
      case "query": return parsed.groups.length + parsed.words.length + named.length > 0;
    }
  });

  // First as asked, then one limit loosened at a time, then several together. What the user asked to eat goes last.
  const limits = active.filter((r) => r !== "query");
  const attempts: Relaxable[][] = [[], ...limits.map((r) => [r]), ...limits.map((_, i) => limits.slice(0, i + 1)).slice(1)];
  if (active.includes("query")) attempts.push(["query"], [...active]);
  let rows: Awaited<ReturnType<typeof runSearch>> = [];
  let relaxed: Relaxable[] = [];
  for (const attempt of attempts) {
    rows = await runSearch(db, profile, filters, parsed, new Set(attempt), named);
    relaxed = attempt;
    if (rows.length) break;
  }

  const describe = (row: (typeof rows)[number]) => ({
    id: row.dishId, name: row.dishName, price: row.price, veg_type: row.vegType, jain_friendly: row.jainFriendly,
    spice_level: row.spiceLevel, allergens: [...new Set([...row.allergens, ...row.derivedAllergens])], rating: row.dishRating,
    eta_minutes: etaMinutes([row.prepMinutes], row, profile),
    ...(row.taste ? { taste: row.taste > 0 ? ("disliked" as const) : ("liked" as const) } : {}),
  });
  const grouped = new Map<string, { id: string; name: string; cuisine: string; rating: number; open_hours: string; dishes: ReturnType<typeof describe>[] }>();
  for (const row of rows) {
    let restaurant = grouped.get(row.restaurantId);
    if (!restaurant) {
      if (grouped.size === MAX_RESTAURANTS) continue;
      restaurant = { id: row.restaurantId, name: row.restaurantName, cuisine: row.cuisine, rating: row.restaurantRating, open_hours: row.openHours, dishes: [] };
      grouped.set(row.restaurantId, restaurant);
    }
    restaurant.dishes.push(describe(row));
  }

  const restaurantsOut = [...grouped.values()];
  const unknownAllergens = [...profile.allergens, ...normaliseAllergens(filters.excludeAllergens ?? [])].filter((a) => !isKnownAllergen(a));
  return {
    city: profile.city,
    exact_match: restaurantsOut.length > 0 && relaxed.length === 0,
    /** Which of the caller's limits these results break. Empty when they all hold. */
    relaxed: restaurantsOut.length ? relaxed : [],
    /** Tell the user about these: our data cannot confirm them. */
    could_not_check: [...new Set([...parsed.unchecked, ...unknownAllergens])],
    restaurants: restaurantsOut,
  };
}
