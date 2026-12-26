import { z } from "zod";
import { CITY_CENTRES, DEFAULT_BUDGET, DEFAULT_CITY, type City, type Diet } from "./constants";
import { DomainError } from "./errors";
import { distanceKm } from "./eta";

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
  gluten: ["gluten"], wheat: ["gluten"], maida: ["gluten"], gehu: ["gluten"], gehun: ["gluten"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"],
  peanut: ["peanut"], groundnut: ["peanut"], moongphali: ["peanut"], mungfali: ["peanut"], mungphali: ["peanut"], moongfali: ["peanut"], singdana: ["peanut"],
  "tree nut": ["tree_nut"], treenut: ["tree_nut"], cashew: ["tree_nut"], almond: ["tree_nut"],
  walnut: ["tree_nut"], pistachio: ["tree_nut"], kaju: ["tree_nut"], badam: ["tree_nut"], akhrot: ["tree_nut"], pista: ["tree_nut"],
  nut: ["peanut", "tree_nut"],
  egg: ["egg"], anda: ["egg"], ande: ["egg"],
  shellfish: ["shellfish"], prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], jhinga: ["shellfish"], crustacean: ["shellfish"],
  fish: ["fish"], machli: ["fish"], machhli: ["fish"],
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

const OwnProfileInput = z.object({
  address: z.string().trim().min(3, "is too short").max(200),
  address_label: z.string().trim().max(20).regex(/^[\p{L} ]*$/u, "can only have letters").nullish(),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
});

/** Farther than this from the city centre, a shared location is not in the chosen city. */
const MAX_KM_FROM_CENTRE = 40;

/** The profile a signed-in user saves for themselves. */
export function parseOwnProfile(input: unknown): Profile & { address: string; addressLabel: string } {
  const base = parseProfile(input);
  const parsed = OwnProfileInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new DomainError("INVALID_INPUT", `${issue?.path.join(".")}: ${issue?.message}`);
  }
  const { address, address_label, lat, lng } = parsed.data;
  const point = lat != null && lng != null ? { lat, lng } : CITY_CENTRES[base.city];
  if (distanceKm(point, CITY_CENTRES[base.city]) > MAX_KM_FROM_CENTRE) {
    throw new DomainError("INVALID_INPUT", `Your location is not in ${base.city}.`, "Pick the city you are in, or save without a location.");
  }
  return { ...base, ...point, address, addressLabel: address_label ?? "" };
}
