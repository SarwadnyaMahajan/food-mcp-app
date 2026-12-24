import { describe, expect, it } from "vitest";
import { DATASET_ALLERGENS, DIETS, type Diet } from "@/core/constants";
import { checkDish, isAllowed, type DishFacts } from "@/core/policy";
import { baseDishName, derivedAllergens, loadDataset } from "@/db/catalogue";
import { DISHES } from "../../data/ontology";

const { dishes } = loadDataset();
const facts = (d: (typeof dishes)[number]): DishFacts => ({
  vegType: d.veg_type, jainFriendly: d.jain_friendly, allergens: d.allergens,
  derivedAllergens: derivedAllergens(baseDishName(d.name)), ontologyReviewed: baseDishName(d.name) in DISHES,
});
const dish = (over: Partial<DishFacts> = {}): DishFacts => ({
  vegType: "veg", jainFriendly: true, allergens: [], derivedAllergens: [], ontologyReviewed: true, ...over,
});

describe("diet", () => {
  const allowed: Record<Diet, string[]> = {
    veg: ["veg", "veg+jain"], jain: ["veg+jain"], eggetarian: ["veg", "veg+jain", "egg"], nonveg: ["veg", "veg+jain", "egg", "nonveg"],
  };
  for (const diet of DIETS) {
    for (const kind of ["veg", "veg+jain", "egg", "nonveg"]) {
      it(`${diet} user, ${kind} dish`, () => {
        const d = dish({ vegType: kind.split("+")[0], jainFriendly: kind.endsWith("jain") });
        expect(isAllowed({ diet, allergens: [] }, d)).toBe(allowed[diet].includes(kind));
      });
    }
  }
  it("blocks an unrecognised diet or dish type instead of guessing", () => {
    expect(isAllowed({ diet: "keto" as Diet, allergens: [] }, dish())).toBe(false);
    for (const diet of DIETS) expect(isAllowed({ diet, allergens: [] }, dish({ vegType: "unknown" }))).toBe(false);
  });
  it("does not trust jain_friendly on a dish that is not veg", () => {
    expect(isAllowed({ diet: "jain", allergens: [] }, dish({ vegType: "nonveg", jainFriendly: true }))).toBe(false);
  });
});

describe("allergens", () => {
  it("blocks an allergen from the dataset or from the ontology", () => {
    expect(checkDish({ diet: "nonveg", allergens: ["egg"] }, dish({ allergens: ["egg"] }))[0]?.code).toBe("ALLERGEN_BLOCKED");
    expect(checkDish({ diet: "nonveg", allergens: ["fish"] }, dish({ derivedAllergens: ["fish"] }))[0]?.code).toBe("ALLERGEN_BLOCKED");
  });
  it("blocks what it cannot verify", () => {
    expect(checkDish({ diet: "nonveg", allergens: ["sesame"] }, dish())[0]?.code).toBe("ALLERGEN_UNVERIFIED");
    expect(checkDish({ diet: "nonveg", allergens: ["fish"] }, dish({ ontologyReviewed: false }))[0]?.code).toBe("ALLERGEN_UNVERIFIED");
  });
  it("applies extra allergens from the chat on top of the profile", () => {
    expect(isAllowed({ diet: "nonveg", allergens: [] }, dish({ allergens: ["soy"] }), ["soy"])).toBe(false);
  });
  it("lists every reason", () => {
    expect(checkDish({ diet: "veg", allergens: ["egg", "dairy"] }, dish({ vegType: "egg", allergens: ["egg", "dairy"] }))).toHaveLength(3);
  });
});

describe("all 3,000 dishes against every diet and allergen", () => {
  it("never allows a dish the dataset says is unsafe, and never blocks a safe one", () => {
    let checked = 0;
    const mistakes: string[] = [];
    for (const diet of DIETS) {
      for (const allergen of [undefined, ...DATASET_ALLERGENS]) {
        for (const d of dishes) {
          const dietOk =
            diet === "nonveg" || (diet === "eggetarian" && d.veg_type !== "nonveg") ||
            (diet === "veg" && d.veg_type === "veg") || (diet === "jain" && d.veg_type === "veg" && d.jain_friendly);
          const expected = dietOk && !(allergen && d.allergens.includes(allergen));
          if (isAllowed({ diet, allergens: allergen ? [allergen] : [] }, facts(d)) !== expected) mistakes.push(`${diet}/${allergen}/${d.id}`);
          checked++;
        }
      }
    }
    expect(mistakes).toEqual([]);
    expect(checked).toBe(3000 * 4 * 8);
  });
});
