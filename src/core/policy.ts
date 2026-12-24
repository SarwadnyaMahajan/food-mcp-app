import { DATASET_ALLERGENS, ONTOLOGY_ALLERGENS, type Diet } from "./constants";

/**
 * The one place that decides whether a person may be offered a dish.
 * Search, cart, preview and order placement must all call it. It fails closed:
 * anything it does not recognise is blocked.
 */

export type Diner = { diet: Diet; allergens: readonly string[] };

export type DishFacts = {
  vegType: string;
  jainFriendly: boolean;
  /** Tags from the dataset. */
  allergens: readonly string[];
  /** Certain facts from the ontology. They can only add restrictions. */
  derivedAllergens: readonly string[];
  /** False when the ontology has no entry for this dish. */
  ontologyReviewed: boolean;
};

export type BlockReason = {
  code: "DIET_BLOCKED" | "ALLERGEN_BLOCKED" | "ALLERGEN_UNVERIFIED";
  message: string;
  allergen?: string;
};

const DATASET = new Set<string>(DATASET_ALLERGENS);
const ONTOLOGY = new Set<string>(ONTOLOGY_ALLERGENS);

export const isKnownAllergen = (allergen: string): boolean => DATASET.has(allergen) || ONTOLOGY.has(allergen);

function dietAllows(diet: Diet, dish: DishFacts): boolean {
  switch (diet) {
    case "nonveg":
      return ["veg", "egg", "nonveg"].includes(dish.vegType);
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly === true;
    default:
      return false;
  }
}

export function checkDish(diner: Diner, dish: DishFacts, extraAllergens: readonly string[] = []): BlockReason[] {
  const reasons: BlockReason[] = [];

  if (!dietAllows(diner.diet, dish)) {
    reasons.push({ code: "DIET_BLOCKED", message: `This dish does not fit a ${diner.diet} diet.` });
  }

  for (const allergen of new Set([...diner.allergens, ...extraAllergens])) {
    if (dish.allergens.includes(allergen) || dish.derivedAllergens.includes(allergen)) {
      reasons.push({ code: "ALLERGEN_BLOCKED", allergen, message: `This dish contains ${allergen.replace("_", " ")}.` });
    } else if (!DATASET.has(allergen) && !(ONTOLOGY.has(allergen) && dish.ontologyReviewed)) {
      reasons.push({
        code: "ALLERGEN_UNVERIFIED",
        allergen,
        message: `We have no data on ${allergen}, so we cannot confirm this dish is safe.`,
      });
    }
  }
  return reasons;
}

export const isAllowed = (diner: Diner, dish: DishFacts, extraAllergens: readonly string[] = []): boolean =>
  checkDish(diner, dish, extraAllergens).length === 0;
