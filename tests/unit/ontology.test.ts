import { describe, expect, it } from "vitest";
import { baseDishName, derivedAllergens, loadDataset } from "@/db/catalogue";
import { CATEGORIES, DISHES, INGREDIENTS } from "../../data/ontology";

const { dishes, restaurants } = loadDataset();

describe("dataset", () => {
  it("loads all rows with unique ids", () => {
    expect(new Set(restaurants.map((r) => r.id)).size).toBe(120);
    expect(new Set(dishes.map((d) => d.id)).size).toBe(3000);
  });
});

describe("ontology", () => {
  it("covers every dish in the dataset", () => {
    expect([...new Set(dishes.map((d) => baseDishName(d.name)))].filter((n) => !(n in DISHES))).toEqual([]);
  });
  it("only points at concepts that exist", () => {
    for (const d of Object.values(DISHES)) {
      for (const c of d.is_a ?? []) expect(CATEGORIES).toHaveProperty(c);
      for (const i of d.contains ?? []) expect(INGREDIENTS).toHaveProperty(i);
    }
  });
  it("is stricter than the dataset only for fish in Fish Fry", () => {
    const stricter = new Set<string>();
    for (const d of dishes) {
      const base = baseDishName(d.name);
      for (const a of derivedAllergens(base)) if (!(d.allergens as string[]).includes(a)) stricter.add(`${base}: ${a}`);
    }
    expect([...stricter]).toEqual(["Fish Fry: fish"]);
  });
});
