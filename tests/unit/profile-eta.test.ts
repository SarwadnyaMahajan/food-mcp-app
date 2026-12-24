import { describe, expect, it } from "vitest";
import { CITY_CENTRES } from "@/core/constants";
import { distanceKm, etaMinutes } from "@/core/eta";
import { normaliseAllergens, parseProfile } from "@/core/profile";
import { loadDataset } from "@/db/catalogue";
import { createRateLimiter } from "@/server/rate-limit";

describe("parseProfile", () => {
  it("accepts the exact contract from the brief", () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
      expect(parseProfile({ diet, allergens: ["peanut"], city: "Pune", budget: 500 })).toMatchObject({ diet, allergens: ["peanut"], city: "Pune", budget: 500, lat: 18.5204 });
    }
  });
  it("normalises spellings and fills defaults", () => {
    expect(parseProfile({ diet: "Non-Veg", allergens: ["Peanuts", "milk"], city: "bangalore" })).toMatchObject({
      diet: "nonveg", allergens: ["dairy", "peanut"], city: "Bengaluru", budget: 500,
    });
    expect(parseProfile({ diet: "veg" })).toMatchObject({ allergens: [], city: "Bengaluru", budget: 500 });
  });
  it.each([
    null, [], "x", {}, { diet: "keto" }, { diet: "constructor" }, { diet: "veg", allergens: "peanut" }, { diet: "veg", budget: -5 },
    { diet: "veg", budget: "500" }, { diet: "veg", city: "Paris" }, { diet: "veg", city: "__proto__" }, { diet: "veg", allergens: Array(21).fill("egg") },
  ])("rejects bad input %j", (input) => {
    expect(() => parseProfile(input)).toThrow();
  });
  it("maps broad words to every allergen they could mean", () => {
    expect(normaliseAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
    expect(normaliseAllergens(["Tree-Nuts", "tree_nut", "seafood"])).toEqual(["fish", "shellfish", "tree_nut"]);
  });
  it("keeps an unknown allergen so the policy can block it", () => {
    expect(normaliseAllergens(["sesame", " ", "none"])).toEqual(["sesame"]);
  });
});

describe("eta", () => {
  const home = CITY_CENTRES.Bengaluru;
  it("uses the slowest dish plus travel at 25 km/h", () => {
    expect(etaMinutes([10, 25, 15], home, home)).toBe(25);
    const north = { lat: home.lat + 0.1, lng: home.lng };
    expect(distanceKm(home, north)).toBeCloseTo(11.12, 2);
    expect(etaMinutes([10], north, home)).toBe(37); // 10 + 26.7, rounded up
  });
  it("puts every restaurant within 15 km of its city centre", () => {
    for (const r of loadDataset().restaurants) expect(distanceKm(r, CITY_CENTRES[r.city])).toBeLessThan(15);
  });
});

describe("rate limiter", () => {
  it("blocks over the limit, per key, and resets", () => {
    const allow = createRateLimiter(2, 1000);
    expect([allow("a", 0), allow("a", 1), allow("a", 2), allow("b", 2), allow("a", 1000)]).toEqual([true, true, false, true, true]);
  });
  it("does not grow without bound", () => {
    const allow = createRateLimiter(1, 1000, 3);
    for (const k of ["a", "b", "c", "d"]) allow(k, 0);
    expect(allow("d", 1)).toBe(false);
  });
});
