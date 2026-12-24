import { z } from "zod";
import { CITY_CENTRES, DEFAULT_BUDGET, DEFAULT_CITY, type City, type Diet } from "./constants";
import { DomainError } from "./errors";

const key = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, " ");

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  jain: "jain",
  eggetarian: "eggetarian",
  egg: "eggetarian",
  nonveg: "nonveg",
  "non veg": "nonveg",
  "non vegetarian": "nonveg",
};

/** A broad word maps to every allergen it could mean. */
const ALLERGEN_ALIASES: Record<string, readonly string[]> = {
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], paneer: ["dairy"], cheese: ["dairy"], doodh: ["dairy"],
  gluten: ["gluten"], wheat: ["gluten"], maida: ["gluten"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"],
  peanut: ["peanut"], groundnut: ["peanut"], moongphali: ["peanut"], mungfali: ["peanut"],
  "tree nut": ["tree_nut"], treenut: ["tree_nut"], cashew: ["tree_nut"], almond: ["tree_nut"],
  walnut: ["tree_nut"], pistachio: ["tree_nut"], kaju: ["tree_nut"], badam: ["tree_nut"],
  nut: ["peanut", "tree_nut"],
  egg: ["egg"], anda: ["egg"],
  shellfish: ["shellfish"], prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], crustacean: ["shellfish"],
  fish: ["fish"],
  seafood: ["fish", "shellfish"],
};

const CITY_ALIASES: Record<string, City> = {
  bangalore: "Bengaluru",
  bombay: "Mumbai",
  "new delhi": "Delhi",
  madras: "Chennai",
  poona: "Pune",
  ...Object.fromEntries(Object.keys(CITY_CENTRES).map((c) => [c.toLowerCase(), c as City])),
};

/** Unknown words are kept, not dropped: the policy engine then blocks what it cannot verify. */
export function normaliseAllergens(input: readonly string[]): string[] {
  const out = new Set<string>();
  for (const raw of input) {
    const k = key(raw).replace(/ (allergy|free)$/, "");
    if (!k || k === "none") continue;
    const known = ALLERGEN_ALIASES[k] ?? ALLERGEN_ALIASES[k.replace(/s$/, "")];
    for (const a of known ?? [k]) out.add(a);
  }
  return [...out].sort();
}

export function normaliseCity(input: string): City {
  const city = Object.hasOwn(CITY_ALIASES, key(input)) ? CITY_ALIASES[key(input)] : undefined;
  if (!city) {
    throw new DomainError(
      "UNSUPPORTED_CITY",
      "Twiggy does not deliver in that city.",
      `Use one of: ${Object.keys(CITY_CENTRES).join(", ")}.`,
    );
  }
  return city;
}

const ProfileInput = z.object({
  diet: z
    .string()
    .max(30)
    .refine((d) => Object.hasOwn(DIET_ALIASES, key(d)), "must be veg, jain, eggetarian or nonveg")
    .transform((d) => DIET_ALIASES[key(d)] as Diet),
  allergens: z.array(z.string().max(40)).max(20).nullish().transform((a) => normaliseAllergens(a ?? [])),
  city: z.string().max(60).nullish(),
  budget: z.number().positive().max(100_000).nullish().transform((b) => Math.floor(b ?? DEFAULT_BUDGET)),
});

export type Profile = { diet: Diet; allergens: string[]; city: City; budget: number; lat: number; lng: number };

export function parseProfile(input: unknown): Profile {
  const parsed = ProfileInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new DomainError("INVALID_INPUT", `${issue?.path.join(".") || "body"}: ${issue?.message ?? "invalid"}`);
  }
  const city = parsed.data.city ? normaliseCity(parsed.data.city) : DEFAULT_CITY;
  return { diet: parsed.data.diet, allergens: parsed.data.allergens, budget: parsed.data.budget, city, ...CITY_CENTRES[city] };
}
