export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

/** Allergens the dataset tags on every dish. */
export const DATASET_ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;

/** Allergens the dataset does not tag, but our reviewed ontology covers. */
export const ONTOLOGY_ALLERGENS = ["fish"] as const;

export const CITY_CENTRES = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
} as const;
export type City = keyof typeof CITY_CENTRES;

export const DEFAULT_CITY: City = "Bengaluru";
export const DEFAULT_BUDGET = 500;

/** Average rider speed for the straight-line distance estimate. */
export const RIDER_KMH = 25;

export const EVAL_TOKEN_TTL_DAYS = 7;

export const MAX_QUANTITY = 50;
export const CONFIRMATION_TTL_MINUTES = 10;
/** Orders above this total need a second, separate confirmation. */
export const RECONFIRM_ABOVE = 2000;

export const ORDER_STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Seconds after placement at which the simulator reaches each status. */
export const SIMULATOR_SECONDS = { PLACED: 0, ACCEPTED: 20, PREPARING: 75, OUT_FOR_DELIVERY: 150, DELIVERED: 240 } as const;
