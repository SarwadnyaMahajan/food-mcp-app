import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hinglish, inWords } from "@/agent/hinglish";
import { languageOf } from "@/agent/language";
import { speakable } from "@/voice/elevenlabs";

describe("which language to answer in", () => {
  it.each(["kuch to teekha dikhao.", "Kuch meetha dikhao", "मुझे पनीर चाहिए", "ek biryani mangwa do", "isko 2 kar do", "haan, order kar do", "mujhe doodh se allergy hai", "sasta wala", "paneer ke saath kya hai"])("%s: Hinglish", (t) => expect(languageOf(t)).toBe("hi"));
  it.each(["Something spicy under ₹300 in 30 minutes", "show me the menu", "I want two masala dosas please", "what is popular?"])("%s: English, also after Hinglish", (t) => expect(languageOf(t, "hi")).toBe("en"));
  it("keeps the language for answers that fit both", () => {
    for (const t of ["yes", "2", "option 3", "masala dosa", "make it two", "checkout", "ok", "no"]) expect([languageOf(t), languageOf(t, "hi")]).toEqual(["en", "hi"]);
  });
  it("is never changed by the name of a dish or restaurant", () => {
    const names = ["dishes", "restaurants"].flatMap((f) => (JSON.parse(readFileSync(`twiggy_genie_v1/${f}.json`, "utf8")) as { name: string }[]).map((r) => r.name));
    expect(names.length).toBeGreaterThan(100);
    expect([...new Set(names.filter((n) => languageOf(n) === "hi" || languageOf(n, "hi") === "en"))]).toEqual([]);
  });
});

/** Every sentence of src/agent and the refusals of src/core that a chat can show. */
const SAID = `
Your cart is empty. What would you like to eat?
2 × Masala Dosa and 1 × Idli comes to ₹340, above your ₹200 limit. Say "something cheaper", or give me a new limit such as "under 350".
That comes to ₹340, above your ₹200 limit. Say "something cheaper", or give me a new limit such as "under 350".
Peanut Chikki (Regular) cannot be ordered. This dish contains peanut. Remove it and I can carry on.
1 × Masala Dosa (Large), 1 × Idli and 2 × Vada for ₹1,240, in about 38 minutes. The total ₹1,240 is above the usual budget of ₹500. Shall I place it?
The cart already has food from Dosa Co 25. One order can only come from one restaurant. Shall I empty the cart and add Pav Bhaji and Vada from Royal Darbar 61 instead?
Your cart has Masala Dosa and Idli, which I can no longer order for you: This dish contains tree nut. Say "remove the Masala Dosa" and I will find something else.
Dal Makhani cannot be ordered. This dish does not fit a jain diet. We have no data on mustard, so we cannot confirm this dish is safe.
Dosa cannot be ordered. Spice Junction 13 is in Pune and does not deliver to Mumbai. Spice Junction 13 is closed and cannot take orders.
I could not find biryani near you that fits your diet, allergies and limits. Would you like to try something else?
I could not find a match under ₹100, within 20 minutes and at that spice level. These are the closest safe options. Tell me a number to pick one.
I could not find dosa with that rating. These are the closest safe options. Tell me a number to pick one. I have no data on garlic and mustard, so please check that with the restaurant.
I could not find dosa that fits. I have no data on garlic, so I cannot promise any dish is safe. Would you like to try something else?
I could not find idli near you that fits, but I did find dosa and vada. Tell me a number to add one.
I found no single restaurant near you with dosa and biryani, and one order can only come from one. Here is the best of each. Which one would you like?
Royal Darbar 61 is closed right now. What else would you like to eat?
There are 3 places with that name near you. Whose menu would you like to see?
Open near you now: 12 South Indian restaurants. Whose menu would you like to see?
Open near you now: 1 restaurant. Whose menu would you like to see?
Dosa Co 25 has no biryani that fits. Nothing there meets those limits, so this is everything that is safe for you. Here is the menu of Dosa Co 25, best rated first. I left out 3 dishes that do not suit your diet or allergies. Tell me a number to add one.
Here is what fits at Dosa Co 25, best rated first. I left out 1 dish that does not suit your diet or allergies. Tell me a number to add one.
Nothing on the menu of Dosa Co 25 suits your diet and allergies. Shall we look somewhere else?
I could not find an open restaurant called "taj" near you. Is there another one you like, or what would you like to eat?
These are the best-rated dishes at Dosa Co 25 that suit you. Which one would you like?
Happy to help! What are you in the mood for: something spicy, a biryani, a light meal or a dessert? You can add a budget too.
Got it, I will stick to that in this chat. What would you like to eat?
I did not understand "zorblax", but these match "biryani". Tell me a number to add one.
Here are some options that fit. Tell me a number to add one.
I took out Vada. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
I removed Vada. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
I removed Vada. Your cart is empty now. What would you like instead?
There is nothing in your cart yet. Which dish do you mean?
Your cart is empty. What would you like to order?
I do not see "biryani" in your cart. It has Idli and Vada.
Which one do you mean: Idli and Vada?
Of these, Idli from Dosa Co 25 is the best match: ₹120, 20 minutes, spice 2 of 5. Shall I add it?
I could not find anything less spicy than Idli that suits you.
I could not find anything faster than Idli that suits you.
I swapped Vada for Idli (₹120 instead of ₹180). 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
I swapped Vada for Idli (20 minutes instead of 35). 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
I swapped Vada for Idli (spice 1 instead of 4). 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
Your cart already has food from Dosa Co 25. Shall I empty it and add your usual order from Royal Darbar 61 instead?
Royal Darbar 61 is not on Twiggy any more. What would you like instead?
I cannot repeat that order now. It is no longer on the menu. What would you like instead?
Your last order from Royal Darbar 61 again. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
Your usual from Royal Darbar 61, which you have ordered 3 times. I left out Vada and Pav Bhaji. It does not fit what you told me in this chat. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
Your usual from Royal Darbar 61. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
I found no past order from "taj". What would you like to eat?
You have not ordered with me yet, so I do not know your usual. What would you like to eat?
Which one would you like? Tell me its number.
Please check this first. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
Just to be sure, please answer with only "yes", or tell me what to change. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
There is nothing waiting for a yes. What would you like to eat?
This is a large order, ₹5440, so I need more than a spoken yes. Please type yes to place it.
Done! Your order from Dosa Co 25 is placed. Order TW-AB23CD45EF, ₹296, arriving in about 38 minutes.
One more check, because this is a large order: the total is ₹5440. Are you sure you want to place it?
The order changed after the preview. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
That confirmation has expired. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
That confirmation id is not valid.
This confirmation was already used, so no new order was placed.
Ordering is paused for a short while. Nothing was ordered.
No problem, I have not ordered anything. Your cart is saved. What would you like to change?
Okay, your cart stays as it is. What would you like next?
Okay. What would you like instead?
Okay, no problem. Tell me when you feel like eating something.
You're welcome! Your order is not placed yet. Say yes if you want me to place it.
Bye! Come back when you are hungry.
Sorry, I did not get that. Shall I place the order? Please say yes or no.
Sorry, I did not get that. Tell me a dish, or something like "spicy under 300".
Yes, I am finding food for you in Pune. What would you like to eat?
We deliver in Mumbai, but your profile says Pune, so I only show restaurants there. Change the city in your profile to order in Mumbai.
Your profile says Pune, so I only show restaurants there. We deliver in Mumbai, Delhi and Pune.
Your cart is empty, so there is nothing to time yet. Every dish I show has its delivery time next to it. What would you like to eat?
Your order from Dosa Co 25 is out for delivery. It was due about 38 minutes after you ordered.
Your order from Dosa Co 25 is preparing.
Hi, I am Genie. Tell me what you feel like eating, for example "something spicy under 300 in 30 minutes", and I will find dishes that are safe for you.
You have no orders yet.
Okay, I have not ordered anything. Your cart is saved.
You have no order to cancel.
Your order from Dosa Co 25 is cancelled.
The order is out for delivery, so it can no longer be cancelled.
I do not know a dish or ingredient called "xyz", so I could not save that.
Saved. I will show paneer first from now on. This only changes the order. If you must never eat something, add it to your profile and I will block it.
Done, I forgot paneer and biryani. Your diet and allergies have not changed.
I had nothing like that saved.
Your cart is empty now. What would you like to eat?
Please pick a number from 1 to 5.
I have not shown you any options yet. What would you like to eat?
I can add 1 to 50 of a dish. Please say it again with a number in that range, for example "make it 2".
At most 50 of one dish per order.
3 of which one? Tell me its number.
Okay, your cart stays as it is. What else are you in the mood for?
Okay, your cart stays as it is. Here are the others.
I have no more options for that. What else are you in the mood for?
Here are the others. Tell me a number and I will swap it for Vada.
Here are some more. Tell me a number to add one.
Here is what I found. Tell me a number to pick one.
Could you tell me a bit more about what you would like to eat?
If someone has trouble breathing, swelling or a strong allergic reaction, call 112 now or go to the nearest hospital. Please do not wait for a reply here. I have not ordered anything with this message.
I have no data on garlic, so I will not order any dish for you in this chat rather than guess.
From now on I leave out every dish with peanut and dairy in this chat. Add it to your profile to keep it for good. What would you like to eat?
By our data, nothing in your cart has peanut, and I will leave it out from now on. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
I can only help with food and your orders here. What would you like to eat?
I found no orders with dosa from Dosa Co 25 last week. What would you like to eat?
You placed 3 orders this month.
You spent ₹1,240 on 3 orders from Dosa Co 25 so far.
Your most ordered dishes so far: Idli (3), Vada (2).
Your most used restaurants this week: Dosa Co 25 (3).
Your last 5 of 8 orders so far. 12 Dec: 1 × Idli, 2 × Vada from Dosa Co 25, ₹296. 3 Nov: 1 × Idli from Royal Darbar 61, ₹120.
You placed 1 order yesterday. 25 Dec: 1 × Idli from Dosa Co 25, ₹120.
1 × Idli for ₹120, in about 20 minutes. It goes to Home, Pune. You can also add a note for the chef. Shall I place it?
I took out Vada. Where should it go?
Okay, this goes to Office, Pune. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
Okay, this goes to Office, Pune. What would you like to eat?
I have no saved address called "gym". Pick one of these, or add it.
Tap "Add a new address" and fill it in. It can also be for someone else, with their phone number.
Dosa Co 25 does not deliver to Mumbai. Shall I empty the cart and look for food there?
Okay, your cart is empty and I am looking for food in Mumbai now. What would you like to eat?
What should I tell the chef?
I will tell the chef: "no onions and less oil". A note alone is not safe enough, so I also leave out every dish with peanut and dairy. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
Okay, no note for the chef. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
That is too long for a note. Please use at most 140 characters.
From now on I leave out every dish with peanut and dairy. I saved the allergy in your profile, so you never have to tell me again. What would you like to eat?
There is no phone line in this demo, but you can tell me here, by typing or speaking. What went wrong with your order from Dosa Junction 7?
You have no orders yet, so there is nothing to fix. What would you like to eat?
I am sorry about that. I opened help ticket HELP-7K2M9QAB for your order from Dosa Junction 7. This is a demo, so no person will answer it.
I am sorry about that. I opened help ticket HELP-7K2M9QAB. This is a demo, so no person will answer it.
Please do not eat any more of it. If anyone feels unwell, call 112 now. This is already in help ticket HELP-7K2M9QAB.
No money moves in this demo, so nothing was charged and there is nothing to pay back. This is already in help ticket HELP-7K2M9QAB.
That order was cancelled, so there is nothing to fix.
That order was cancelled, so there is nothing to rate.
Your order arrived after 4 min, and we said about 18.
Your order is not late yet. We said about 18 minutes, and 3 min passed.
Your order has not arrived yet. Tell me once you have it.
You can rate your order once it has arrived.
Write "help:" and then what happened, for example "help: the rider was rude".
You have no help tickets.
How was your order from Dosa Junction 7?
Thank you! You gave Dosa Junction 7 5 of 5. To say more, write "feedback:" and then your words.
Thank you, I saved your feedback about Dosa Junction 7.
I am sorry it was not better. You gave Dosa Junction 7 2 of 5. I will show this dish last from now on. What went wrong?
I am sorry about that. I opened help ticket HELP-7K2M9QAB for your order from Dosa Junction 7. If our care team answers, you will see it in this chat.
2 × Masala Dosa and 1 × Idli for ₹544, arriving today at 8:00 pm. Checked for you and Mom. Shall I place it?
Done! Your order from Dosa Co 25 is placed. Order TW-AB23CD45EF, ₹296, arriving tomorrow at 1:30 pm.
Your order from Dosa Co 25 is planned. It arrives 28 Dec at 1:30 pm.
Your order is not late yet. It should arrive tomorrow at 1:00 pm.
Your order arrived by the time you chose.
1 × Idli for ₹120, in about 20 minutes. It can no longer arrive today at 8:00 pm, so it comes as soon as possible. Shall I place it?
Okay, for tomorrow at 1:00 pm. What would you like to eat?
The time you gave, today at 9:00 am, has passed. Give me another time, or say "checkout" to go on without one.
Okay, as soon as possible. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
When should it arrive? You can also say a time, such as "tomorrow at 1 pm".
I can plan an order up to 2 days ahead. Give me another time, or say "checkout" to go on without one.
Dosa Co 25 is closed then. It is open from 10:00 am to 11:00 pm. Give me another time, or say "checkout" to go on without one.
That is too soon. The food needs about 25 minutes. Give me another time, or say "checkout" to go on without one.
Your order from Dosa Co 25 is cancelled. A dish no longer fits the diet and allergies you saved.
I cancelled your planned order from Dosa Co 25, because it no longer fits.
Okay, this order is checked for you and Mom. What would you like to eat?
Okay, this order is only for you. What would you like to eat?
From now on I leave out every dish with peanut. It is on Mom's card now, so next time just say "for Mom". What would you like to eat?
Your last order from Dosa Co 25 again. I added Masala Dosa. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
Your last order from Dosa Co 25 again. I found no raita there that fits. I did not understand "purple", so I changed nothing there. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
How would you like to pay?
Okay, cash on delivery. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
Okay, UPI. This is a demo, so the QR code takes no money. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
These are the demo offers. Pick one to use it.
I know no offer called "FREE99". Say "offers" to see them.
GENIE50 is on your bill. 2 × Idli for ₹310, in about 20 minutes. Shall I place it?
Okay, no offer. 1 × Idli for ₹120, in about 20 minutes. Shall I place it?
GENIE50 needs dishes for ₹299, and the cart has ₹120. Your order stays as it is. Say "checkout" to see it again.
1 × Idli for ₹120, in about 20 minutes. GENIE50 no longer applies, because the dishes cost less now. Shall I place it?
Something went wrong on my side. Nothing new was ordered unless you see an order above. Please try again.
Something went wrong and nothing was changed. Please try again.
Twiggy is very busy right now. Nothing was changed.`.trim().split("\n");

/** "Is", "to", "the" and "me" can be Hindi, so they are not here. */
const LEFT_IN_ENGLISH = /\b(?:your|you|would|what|which|tell|here|shall|cannot|could|from|with|and|this|that|are|has|have|nothing|please|found|not|for|give|did|was|of)\b/i;
const facts = (t: string) => [...t.matchAll(/₹[\d,]+|\d[\d,]*/g)].map((m) => m[0].replace(/,$/, "")).sort();

describe("Genie's sentences in Hinglish", () => {
  it.each(SAID)("%s", (said) => {
    const t = hinglish(said);
    // Phrases in quotes are examples of what to type, and those stay as they are.
    expect(t.replace(/"[^"]*"/g, "")).not.toMatch(LEFT_IN_ENGLISH);
    expect(t).not.toMatch(/undefined|\$\d/);
    for (const f of facts(said)) expect(facts(t)).toContain(f);
    for (const name of ["Dosa Co 25", "Royal Darbar 61", "Spice Junction 13", "Masala Dosa", "Peanut Chikki", "peanut", "tree nut", "jain", "TW-AB23CD45EF"]) if (said.includes(name)) expect(t).toContain(name);
    expect(t.includes("?")).toBe(said.includes("?"));
  });
  it("leaves other text, such as an AI's own answer, as it is", () => {
    const own = "Biryani thodi spicy hoti hai. Kya aap try karna chahenge?";
    expect(hinglish(own)).toBe(own);
  });
});

describe("reading Hinglish aloud", () => {
  it("spells out every number, because digits were misheard", () => {
    expect([0, 7, 15, 40, 99, 100, 296, 1632, 5440, 120000].map(inWords)).toEqual(["zero", "seven", "fifteen", "forty", "ninety nine", "one hundred", "two hundred ninety six", "one thousand six hundred thirty two", "five thousand four hundred forty", "one lakh twenty thousand"]);
    expect(speakable("1 × Masala Dosa, ₹1,296, lagbhag 38 minute mein. Order kar doon?", "hi")).toBe("one Masala Dosa, one thousand two hundred ninety six rupaye, lagbhag thirty eight minute mein. Order kar doon?");
    expect(speakable("Ho gaya! Dosa Co 25 se aapka order place ho gaya. Order TW-AB23CD45EF, ₹296, lagbhag 38 minute mein pahunchega.", "hi")).not.toMatch(/TW-|\d/);
    expect(speakable("2 × Idli for ₹240.")).toBe("2 Idli for 240 rupees.");
  });
});
