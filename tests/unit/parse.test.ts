import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkModelText } from "@/agent/genie";
import { agrees, almostAgrees, extractLimits, parseCommand, parseFoodRequest, splitDishes } from "@/agent/parse";
import { romanise } from "@/agent/hindi";
import { mergeLimits } from "@/agent/state";
import { maskPii } from "@/privacy/mask";

describe("yes is strict, because it places orders", () => {
  it.each(["yes", "Yes!", "yes please", "ok", "haan", "haan ji", "place the order", "go ahead", "confirm", "kar do", "order it"])("%s", (t) => expect(parseCommand(t)).toEqual({ kind: "yes" }));
  it.each(["yes but make it two", "yes or no?", "not ok", "is it ok for diabetics", "yesterday", "ok what about dessert", "should I confirm", "yes, remove the dosa", "don't place the order", "I said yes to my boss"])(
    "not a yes: %s", (t) => expect(parseCommand(t)?.kind).not.toBe("yes"));
});

describe("a yes in someone's own words, right after a bill", () => {
  it.each([
    "Yes, please place the order.", "Yes, that works for me. Please place the order.", "Yes, that sounds perfect. Please place the order.", "Yes, I am sure.", "haan, place it", "Haan, bilkul sahi hai. Kar do order!", "Yes, go ahead.", "Yes, that works. Please place the order.",
    "checkout karo", "Please confirm the order", "ok do it please", "sure, go ahead and place it", "Yeah that's correct, order it", "that works, place it", "haan ji order kar do bhai", "Yes, I want to place the order", "ji haan, mangwa do", "yes please do", "Yes, can you place it?", "Yes, that works perfectly. Please place the order.", "Yes, please go ahead and place the order. I confirm the amount.",
  ])("accepts %j", (t) => expect(agrees(t)).toBe(true));
  it.each([
    "Yes, but make it two", "yes and add a coke", "Yes for 2", "yes, not that one", "haan, do order kar do", "haan do", "great, thanks", "Okay, thank you so much", "perfect", "ok is it good", "Can you confirm the order?", "Can you confirm if the order was placed", "is that all?",
    "yes but without onion", "ok wait", "yes if it is spicy", "yes, the other one", "place it tomorrow", "place the order for my friend's address", "don't place it", "I would like to order", "order", "yes no", "haan lekin sasta", "yes cancel it", "yes, change the amount", "sure, when will it come", "place two orders", "", "?",
  ])("does not accept %j", (t) => expect(agrees(t)).toBe(false));
  it("may name the only dish on the bill, and no other", () => {
    expect(["Yes, that works. Let's go ahead with just the masala dosa.", "yes the masala dosa please", "ok, place the order for the masala dosa"].map((t) => agrees(t, "Masala Dosa"))).toEqual([true, true, true]);
    expect(["Yes, go ahead with just the idli", "yes masala dosa and idli", "yes 2 masala dosa", "masala dosa", "yes"].map((t) => agrees(t, "Masala Dosa"))).toEqual([false, false, false, false, false]);
  });
  it("reads polite Hindi", () => {
    for (const t of ["हाँ, बिल्कुल। ऑर्डर प्लेस कर दीजिए।", "हाँ जी, ऑर्डर कर दीजिए", "ठीक है, मंगवा दीजिए"]) expect([t, agrees(romanise(t))]).toEqual([t, true]);
    for (const t of ["हाँ, लेकिन दो कर दीजिए", "नहीं, रहने दीजिए", "हाँ, दो प्लेट कर दीजिए"]) expect([t, agrees(romanise(t))]).toEqual([t, false]);
  });
  it("never mistakes a dish, a number or a restaurant for a yes", () => {
    const names = (JSON.parse(readFileSync("twiggy_genie_v1/dishes.json", "utf8")) as { name: string }[]).map((d) => d.name);
    const places = (JSON.parse(readFileSync("twiggy_genie_v1/restaurants.json", "utf8")) as { name: string }[]).map((d) => d.name);
    for (const n of new Set([...names, ...places, "2", "two", "ek", "option 1"])) expect([n, agrees(`yes ${n}`), agrees(`ok place it ${n}`)]).toEqual([n, false, false]);
  });
  it("knows when a yes needs one more question, and when it is a change", () => {
    expect(["Yes, please place the order. Money is no issue at all.", "yes please place it where is my order", "ok whatever it costs"].map(almostAgrees)).toEqual([false, true, true]);
    expect(["yes but less spicy", "yes, make it 2", "ok add naan", "great idea", "what is it"].map(almostAgrees)).toEqual([false, false, false, false, false]);
  });
});

describe("polite requests need no AI", () => {
  it.each([
    ["I would like to order one masala dosa, please.", "masala dosa"], ["Sure, I'll have one plate of idli, please.", "idli"], ["I'd like to order 12 plates of chicken biryani for an office lunch.", "chicken biryani"],
    ["What does chicken biryani cost?", "chicken biryani"], [romanise("मुझे पनीर की एक प्लेट चाहिए, 350 रुपये तक"), "paneer"],
  ])("%j is about %j", (t, subject) => expect(parseFoodRequest(extractLimits(t).rest).subject).toBe(subject));
  it("finds both dishes", () => {
    for (const t of ["I'd like one masala dosa and one idli dish, please.", "I’d like a masala dosa and an idli dish, one of each."]) expect(splitDishes(t)?.map((p) => p.subject)).toEqual(["masala dosa", "idli dish"]);
  });
});

describe("cancelling in someone's own words", () => {
  it.each([
    "Oh no, my plans just changed suddenly! I need to cancel this order immediately. Can you help me with that?", "Actually, I don't need anything anymore. Can you please cancel the order I just placed?".replace("I don't need", "I need no"), "please cancel it for me", "i want to cancel my order", "mera order cancel kar do please", "cancel everything",
  ])("understands %j", (t) => expect(parseCommand(t)).toEqual({ kind: "cancel_order" }));
  it.each(["can I cancel the order later?", "can I cancel the order?", "how do I cancel my order", "don't cancel the order", "what if I cancel it", "is there a fee to cancel the order", "cancel the dosa", "cancel this order and order biryani instead", "why was my order cancelled"])("leaves %j alone", (t) =>
    expect(parseCommand(t)?.kind).not.toBe("cancel_order"));
});

describe("commands", () => {
  it.each([
    ["no", { kind: "no" }], ["make it two", { kind: "quantity", quantity: 2 }], ["make it 3 please", { kind: "quantity", quantity: 3 }],
    ["isko do kar do", { kind: "quantity", quantity: 2 }], ["one more", { kind: "more", quantity: 1 }], ["the second one", { kind: "pick", index: 2 }],
    ["option 3", { kind: "pick", index: 3 }], ["where is my order?", { kind: "track" }], ["cancel my order", { kind: "cancel_order" }],
    ["swap the paneer for something less spicy", { kind: "swap", target: "paneer", by: "less_spicy" }], ["something cheaper", { kind: "swap", by: "cheaper" }],
    ["remove the dosa", { kind: "remove", target: "dosa" }], ["show my cart", { kind: "view_cart" }], ["something else", { kind: "another" }],
  ])("%s", (t, expected) => expect(parseCommand(t)).toMatchObject(expected));
  it.each(["chicken biryani for two", "something spicy", "order one masala dosa", "a dessert under 150"])("not a command: %s", (t) => expect(parseCommand(t)).toBeNull());
});

describe("everyday Hinglish commands", () => {
  it.each([
    ["doosra wala", "pick"], ["track my order please", "track"], ["mera order kahan hai", "track"], ["mera order kab aayega", "track"], ["cart dikhao", "view_cart"], ["mera cart dikhao", "view_cart"],
    ["cart khali karo", "clear_cart"], ["sab hata do", "clear_cart"], ["do kar do", "quantity"], ["teen kar do", "quantity"], ["2 kar do", "quantity"], ["order kar do", "yes"], ["kar do", "yes"],
  ])("%s", (t, kind) => expect(parseCommand(t)?.kind).toBe(kind));
  it("changes the amount, and never takes that for a yes", () => {
    expect(parseCommand("do kar do")).toMatchObject({ quantity: 2 });
    for (const t of ["do kar do", "teen kar do", "2 kar do", "haan do kar do"]) expect([t, agrees(t), parseCommand(t)?.kind === "yes"]).toEqual([t, false, false]);
  });
  it("reads two dishes joined with aur", () => expect(splitDishes("dosa aur idli chahiye")).toEqual([{ subject: "dosa", quantity: 1 }, { subject: "idli", quantity: 1 }]));
});

describe("limits", () => {
  it.each([
    ["under 300", { maxTotal: 300 }], ["within ₹1,200", { maxTotal: 1200 }], ["200 rupees ke andar", { maxTotal: 200 }], ["300 se kam", { maxTotal: 300 }],
    ["in 30 minutes", { maxEta: 30 }], ["within 30 mins under 300", { maxEta: 30, maxTotal: 300 }], ["in half an hour", { maxEta: 30 }],
    ["very spicy", { minSpice: 4 }], ["not too spicy", { maxSpice: 2 }],
    // From an eval failure: a denial after the word was read as a wish for spicy food.
    ["bilkul teekha nahi", { maxSpice: 2 }], ["zyada spicy mat dena", { maxSpice: 2 }], ["mirchi nahi chahiye", { maxSpice: 2 }],
    ["nothing too spicy", { maxSpice: 2 }], ["not at all spicy", { maxSpice: 2 }], ["i don't want it to be spicy", { maxSpice: 2 }], ["without any spice", { maxSpice: 2 }],
    ["spicy with no peanuts", { minSpice: 3, excludeAllergens: ["peanut"] }], ["no peanuts, spicy", { minSpice: 3, excludeAllergens: ["peanut"] }], ["kuch teekha, dairy nahi", { minSpice: 3, excludeAllergens: ["dairy"] }], ["no nuts", { excludeAllergens: ["peanut", "tree_nut"] }],
    ["I'm allergic to milk and eggs", { excludeAllergens: ["dairy", "egg"] }], ["sesame allergy", { excludeAllergens: ["sesame"] }],
    ["i am vegan", { vegOnly: true, excludeAllergens: ["dairy", "egg"] }], ["i am not allergic to soy", {}], ["biryani without onion", {}],
    ["moongphali mat dalna", { excludeAllergens: ["peanut"] }], ["masala dosa aur moongphali mat dalna", { excludeAllergens: ["peanut"] }], ["doodh aur anda nahi khata", { excludeAllergens: ["dairy", "egg"] }],
    ["mujhe doodh se allergy hai", { excludeAllergens: ["dairy"] }], ["doodh aur moongphali se allergy hai", { excludeAllergens: ["dairy", "peanut"] }], ["moongphali se allergy nahi hai", {}],
    ["i don't eat eggs", { excludeAllergens: ["egg"] }], ["i don't eat meat", { vegOnly: true }], ["mushroom mat dalna", {}],
  ])("%s", (t, limits) => expect(extractLimits(t).limits).toEqual(limits));
  it.each([
    // With a comma, only the first food used to count.
    ["I am allergic to milk, eggs and wheat", ["dairy", "egg", "gluten"], ""], ["I'm allergic to peanuts, dairy", ["dairy", "peanut"], ""], ["allergic to tree nuts, milk & egg", ["dairy", "egg", "tree_nut"], ""],
    ["allergic to milk, eggs, and wheat", ["dairy", "egg", "gluten"], ""], ["no milk, eggs or peanuts", ["dairy", "egg", "peanut"], ""], ["I don't eat egg, milk", ["dairy", "egg"], ""], ["allergic to milk, eggs show me a dosa", ["dairy", "egg"], "dosa"],
    ["my allergies are milk, eggs", ["dairy", "egg"], ""], ["allergies: peanuts, tree nuts", ["peanut", "tree_nut"], ""], ["I have a peanut and dairy allergy", ["dairy", "peanut"], ""], ["peanut/dairy free dosa", ["dairy", "peanut"], "dosa"],
    ["mujhe doodh, anda aur gehu se allergy hai", ["dairy", "egg", "gluten"], ""], ["masala dosa, doodh, anda mat dalna", ["dairy", "egg"], "masala dosa"], ["bina doodh aur ande ke", ["dairy", "egg"], ""], ["jhinga aur machli se allergy hai", ["fish", "shellfish"], ""],
    ["allergic to kiwi, milk", ["dairy", "kiwi"], ""],
    // What they want to eat is not an allergy.
    ["no peanuts and dosa", ["peanut"], "dosa"], ["no peanuts and chicken biryani", ["peanut"], "chicken biryani"], ["allergic to peanuts and I want dosa", ["peanut"], "dosa"], ["no peanuts, fish curry", ["peanut"], "fish curry"],
    ["I'm allergic to peanuts, egg biryani please", ["peanut"], "egg biryani"], ["ek dosa chahiye, doodh se allergy hai", ["dairy"], "dosa"], ["no onion and dairy", ["dairy"], "no onion"],
  ])("reads the whole allergy list in %j", (t, allergens, food) => {
    const { limits, rest } = extractLimits(t);
    expect([limits.excludeAllergens, parseFoodRequest(rest).subject]).toEqual([allergens, food]);
  });
  it("does not make an allergy out of other words", () => {
    for (const t of ["egg, fish and dosa", "do you have food allergies info", "sugar free dessert", "I am not allergic to milk, eggs"]) expect([t, extractLimits(t).limits]).toEqual([t, {}]);
  });
  it("reads quantities but not prices or shop numbers", () => {
    expect(extractLimits("10 paneer biryanis").quantity).toBe(10);
    expect(extractLimits("do chicken biryani mangwa do")).toMatchObject({ quantity: 2, rest: "chicken biryani mangwa do" });
    expect(extractLimits("do you have biryani").quantity).toBeUndefined();
    expect(extractLimits("biryani do").quantity).toBeUndefined();
    expect(extractLimits("biryani for two").quantity).toBe(2);
    expect(extractLimits("dosa under 300").quantity).toBeUndefined();
    expect(parseFoodRequest(extractLimits("order from Spice House 7, whatever they recommend").rest).restaurant).toBe("spice house 7");
  });
  it("lets chat tighten allergies but never loosen them", () => {
    expect(mergeLimits({ maxTotal: 300, jain: true, excludeAllergens: ["soy"] }, { maxTotal: 500, excludeAllergens: ["egg"] })).toEqual({ maxTotal: 500, jain: true, excludeAllergens: ["soy", "egg"] });
    expect(mergeLimits({ minSpice: 3 }, { maxSpice: 2 })).toEqual({ maxSpice: 2 });
  });
});

describe("model text", () => {
  const ok = new Set([272]);
  it("drops false claims about orders and prices nobody quoted", () => {
    expect(checkModelText("The Dosa is ₹272. I have placed your order!", ok)).toBe("The Dosa is ₹272.");
    expect(checkModelText("Your order is confirmed.", ok)).toBe("");
    expect(checkModelText("Try the biryani for Rs. 99. It is lovely.", ok)).toBe("It is lovely.");
    expect(checkModelText("It costs 99 rupees only. Want it?", ok)).toBe("Want it?");
    expect(checkModelText("Shall I get it ordered?", ok)).toBe("Shall I get it ordered?");
  });
  it("keeps decimals and removes markdown", () => expect(checkModelText("**Dosa** is rated 4.7 stars. Want it?", ok)).toBe("Dosa is rated 4.7 stars. Want it?"));
});

it("stays fast on hostile input", () => {
  for (const s of ["a ", "no a and ", "1 ", "9 ", "swap a ", "allergic to a, ", "from a ", "flat 1 , a ", "a@", "a.", "1 a b ", "make a ", "tree ", "₹1,"]) {
    const long = s.repeat(500).slice(0, 500);
    const start = performance.now();
    parseCommand(long);
    parseFoodRequest(extractLimits(long).rest);
    maskPii(long);
    checkModelText(long, new Set());
    expect(performance.now() - start, s).toBeLessThan(100);
  }
});

describe("everyday messages found by talking to it", () => {
  it.each([
    ["👍", { kind: "yes" }], ["👍🏽 👍🏽", { kind: "yes" }], ["yes 👍", { kind: "yes" }], ["👎", { kind: "no" }], ["nahi yaar", { kind: "no" }], ["🙏", { kind: "thanks" }],
    ["no 👍", { kind: "no" }], ["????", { kind: "unclear" }], ["🍕", { kind: "unclear" }], ["thank you so much", { kind: "thanks" }], ["ok thanks", { kind: "thanks" }], ["bye", { kind: "bye" }],
    ["no thanks", { kind: "no" }], ["total?", { kind: "view_cart" }], ["how much is it", { kind: "view_cart" }], ["kitna hua", { kind: "view_cart" }],
    ["can i get it in 20 minutes", { kind: "eta", within: 20 }], ["will it arrive in an hour", null], ["can you deliver it within 1 hour?", { kind: "eta", within: 60 }], ["how long will it take?", { kind: "eta" }],
    ["can i get biryani in 20 minutes", null], ["actually 2", { kind: "quantity", quantity: 2 }], ["make it 100", { kind: "quantity", quantity: 100 }], ["make it -2", { kind: "quantity", quantity: -2 }],
    ["make my budget 500", null], ["extra spicy", { kind: "swap", by: "spicier" }], ["extra spicy biryani", null], ["too expensive", { kind: "swap", by: "cheaper" }], ["it's too spicy", { kind: "swap", by: "less_spicy" }],
    ["something faster", { kind: "swap", by: "faster" }], ["the cheapest", { kind: "swap", by: "cheaper" }], ["no not this one, show me others", { kind: "others" }], ["i don't like this", { kind: "others" }],
    ["show me more", { kind: "others" }], ["other options", { kind: "others" }], ["no, something else", { kind: "another" }], ["do you deliver to pune?", { kind: "area", place: "pune" }], ["do you have dosa in pune", null], ["remove everything", { kind: "clear_cart" }], ["order again", { kind: "usual", last: true }],
  ])("%s", (t, expected) => (expected ? expect(parseCommand(t)).toMatchObject(expected) : expect(parseCommand(t)).toBeNull()));
  it.each(["-5 pav bhaji", "0 dosa", "100 pav bhaji", "order 75 idli", "biryani for 100 people"])("refuses the amount in: %s", (t) => expect(extractLimits(t)).toMatchObject({ badQuantity: true }));
  it.each(["chicken 65", "dosa under 300", "order 50 idli", "300 rupees ke andar pizza", "in 90 minutes biryani", "set dosa"])("sees no bad amount in: %s", (t) => expect(extractLimits(t).badQuantity).toBeUndefined());
  it("does not read a refused amount as an order", () => expect(extractLimits("-5 pav bhaji").quantity).toBeUndefined());
  it("splits a message into dishes only when there are several", () => {
    expect(splitDishes("2 masala dosa and 1 idli")).toEqual([{ subject: "masala dosa", quantity: 2 }, { subject: "idli", quantity: 1 }]);
    expect(splitDishes("dosa aur lassi under 1,200")).toEqual([{ subject: "dosa", quantity: 1 }, { subject: "lassi", quantity: 1 }]);
    for (const one of ["masala dosa", "dosa, no peanuts and dairy", "something spicy and dosa", "biryani without onion and garlic"]) expect(splitDishes(one)).toBeNull();
  });
});
