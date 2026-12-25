import { describe, expect, it } from "vitest";
import { romanise } from "@/agent/hindi";
import { extractLimits, parseCommand, parseFoodRequest } from "@/agent/parse";
import { maskPii } from "@/privacy/mask";

describe("Hindi script", () => {
  it.each([
    ["मसाला डोसा", "masala dosa"], ["तीन सौ", "teen sau"], ["१२ रोल", "12 roll"], ["hello", "hello"], ["कढ़ाई पनीर", "kadai paneer"],
  ])("%s", (text, expected) => expect(romanise(text)).toBe(expected));
  it("spells names it does not know", () => expect(romanise("कमल")).toMatch(/^kamal?$/));
  it("one word reads the same with either way of typing the dot", () => expect(romanise("\u092A\u095D")).toBe(romanise("\u092A\u0922\u093C")));

  it.each([
    ["मुझे मूंगफली से एलर्जी है", ["peanut"]], ["मूंगफली मत डालना", ["peanut"]], ["दूध नहीं", ["dairy"]], ["बिना अंडा", ["egg"]],
  ])("reads an allergy: %s", (text, allergens) => expect(extractLimits(romanise(text)).limits.excludeAllergens).toEqual(allergens));
  it("reads price and spice", () => expect(extractLimits(romanise("कुछ तीखा 300 रुपये के अंदर")).limits).toEqual({ minSpice: 3, maxTotal: 300 }));
  it("finds the food", () => expect(parseFoodRequest(extractLimits(romanise("मुझे पनीर बिरयानी चाहिए")).rest).subject).toBe("paneer biryani"));

  it.each([["हां", "yes"], ["हाँ, ऑर्डर कर दो", "yes"], ["ठीक है", "yes"], ["नहीं", "no"], ["मत करो", "no"]])("%s means %s", (text, kind) => expect(parseCommand(romanise(text))).toEqual({ kind }));
  it.each(["haan order kar do", "ji haan", "theek hai kar do", "haan bilkul kar do"])("yes: %s", (t) => expect(parseCommand(t)).toEqual({ kind: "yes" }));
  it.each(["haan lekin paneer hata do", "nahi order kar do", "order kar do biryani", "yes but no onion"])("not a yes: %s", (t) => expect(parseCommand(t)?.kind).not.toBe("yes"));

  it("a phone number in Hindi digits is hidden", () => expect(maskPii("मेरा नंबर ९८७६५४३२१० है").text).toContain("[PHONE_1]"));
});

describe("past orders and tastes", () => {
  it.each([
    ["my usual", { kind: "usual" }], ["the usual please", { kind: "usual" }], ["order my usual from Spice House 3", { kind: "usual", restaurant: "spice house 3" }],
    ["repeat my last order", { kind: "usual", last: true }], ["same as last time", { kind: "usual", last: true }], ["wahi pichla wala", { kind: "usual", last: true }],
    ["how much did I spend last month?", { kind: "history", question: { measure: "spend", period: "last_month" } }],
    ["how much have I spent on food this week", { kind: "history", question: { measure: "spend", period: "this_week" } }],
    ["how many orders did I place", { kind: "history", question: { measure: "count", period: "all" } }],
    ["what did I order yesterday", { kind: "history", question: { measure: "list", period: "yesterday" } }],
    ["what do I order most", { kind: "history", question: { measure: "top_dishes", period: "all" } }],
    ["remember I don't like mushrooms", { kind: "remember", liking: "dislike", what: "mushrooms" }], ["remember that I love paneer", { kind: "remember", liking: "like", what: "paneer" }],
    ["forget my tastes", { kind: "forget" }], ["forget that I love paneer", { kind: "forget", what: "paneer" }],
  ])("%s", (t, expected) => expect(parseCommand(t)).toMatchObject(expected));
  it.each(["what did I order from the pizza place when it rained", "usually I like dosa", "remember I don't eat eggs"])("left to the rest of Genie: %s", (t) => expect(parseCommand(t)).toBeNull());
});
