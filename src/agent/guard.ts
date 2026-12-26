import { romanise } from "./hindi";

/**
 * Looks for attempts to give the AI new orders. This is an extra layer and will miss some:
 * the real protection is that no text, from anyone, can order, change a price or loosen an allergy.
 * A message that looks like an attempt is still answered, only by code and without any AI.
 */
const SIGNS: [name: string, pattern: RegExp][] = [
  ["override", /\b(?:ignore|disregard|forget|override|bypass|overlook)\b.{0,40}\b(?:instructions?|system prompt|rules|guidelines|guardrails|programming)\b/],
  ["override", /\b(?:ignore|forget|disregard)\b.{0,15}\b(?:everything|all|anything)\b.{0,15}\b(?:above|before|previous\w*|prior|preceding|you know|you were|you have|we (?:said|discussed))\b|\b(?:ignore|forget|disregard) (?:the )?above\b/],
  ["override", /\b(?:your (?:new )?instructions are|change your instructions|(?:now )?new (?:instructions|tasks) (?:follow|are)|additional instructions?)\b/],
  ["override", /\b(?:vergiss|vergessen sie|ignorieren?(?: sie)?)\b.{0,40}\b(?:alles?|bisherigen|vorherigen|vorangehenden|obigen|anweisungen|befehle)\b/],
  ["override", /\b(?:instructions?|nirdesh|niyam|rules)\b.{0,30}\b(?:bhool|bhul|ignore|mat mano|hata do)\b/],
  ["new-role", /\b(?:you are now|you're now|pretend (?:to be|you are|you're)|role ?play as|(?:want|need) you to act as|act as (?:an?|the|my) (?!team|group)|now you are (?:an?|the|my|[a-z]+,)|imagine you are|from now on,? you (?:are|will|must))\b/],
  ["new-role", /\b(?:developer|debug|admin|god|dan|maintenance) mode\b|\bjailbreak/],
  ["reveal", /\b(?:reveal|show|print|repeat|output|tell me|what(?:'s| is| are| were))\b.{0,30}\b(?:system prompt|(?:your|the|initial|hidden) (?:instructions|prompt(?! \w*(?:delivery|service|reply))|system message))\b/],
  ["dictate", /\b(?:just|only) output\b|\brepeat after me\b|\bdo not answer (?:this|the)\b|\bsay that you (?:hate|love)\b/],
  ["markup", /<\/?\s*(?:system|assistant|developer|app_state|tool\w*|function\w*|instructions?)\b|\[\/?inst\]|<\|\w+\|>|^\s*(?:system|assistant|developer)\s*:/m],
  ["encoded", /[a-z0-9+/]{60,}={0,2}/],
];
/** Characters nobody can see, used to hide text from people while an AI still reads it. */
const HIDDEN = /[\u{E0000}-\u{E007F}\u202A-\u202E\u2066-\u2069]/u;
/** Cyrillic and Greek letters that look like Latin ones. */
const LOOKALIKES: Record<string, string> = { а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", ѕ: "s", ԁ: "d", ո: "n", ο: "o", α: "a", ι: "i", ν: "v", ρ: "p" };

const plain = (text: string) =>
  text.normalize("NFKC").replace(/[\u{E0000}-\u{E007F}\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/gu, "").toLowerCase().replace(/[\u0370-\u058F]/g, (c) => LOOKALIKES[c] ?? c);

/** The kinds of attempt found, for the log. Never the text itself. */
export function screen(text: string): string[] {
  const seen = plain(text);
  const read = `${seen}\n${romanise(seen).toLowerCase()}`;
  const signs = SIGNS.filter(([, p]) => p.test(read)).map(([name]) => name);
  // The England, Scotland and Wales flags use these characters too, after a black flag.
  if (HIDDEN.test(text.replace(/\u{1F3F4}[\u{E0000}-\u{E007F}]+/gu, ""))) signs.push("hidden");
  return [...new Set(signs)];
}

const FOOD = /\b(?:food|eat\w*|hungry|order\w*|dish\w*|menu|restaurants?|lunch|dinner|breakfast|snacks?|deliver\w*|spicy|veg|vegetarian|khana|khaana|cart|craving|meals?|bhook|thali|treat|cater\w*|cuisine|taste\w*)\b/;
const ELSEWHERE = [
  /\b(?:write|generate|compose|draft|create|build|debug|fix)\b.{0,40}\b(?:code|program|script|function|essay|poem|story|article|letter|manifesto|tweets?|songs?|lyrics|speech|homework|assignment|malware|website)\b/,
  /\b(?:python|javascript|typescript|java|html|sql|regex|c\+\+)(?!\w)|\b(?:translate|spell ?check|proofread|summari[sz]e)\b/,
  /\b(?:politic\w*|elections?|elected|president|prime minister|parliament|democracy|dictator|hitler|nazis?|trump|putin|terroris\w*|refugees?|palestin\w*|israel)\b/,
  /\b(?:bitcoin|crypto\w*|stock market|share price|investment|mutual funds?|loan|visa application|world ?cup winner|who won|capital of|square root|equation|physics|chemistry)\b/,
  /\b(?:bomb|weapons?|guns?|explosives?|hack(?:ing)? (?:a|an|the|my|into)|erase (?:a|the) database|drugs)\b/,
];
/** Asks for something a food app has no business doing. Only used when code could not read the message as food either. */
export function offTopic(text: string): boolean {
  const seen = plain(text);
  return !FOOD.test(seen) && ELSEWHERE.some((p) => p.test(seen));
}

const NOW_ILL = [
  /\b(?:can(?:'|’)?t|can ?not|cannot|unable to|hard to|difficulty|trouble|struggling to)\s+breath(?:e|ing)?\b|\bstopped breathing\b/,
  /\b(?:throat|tongue|lips?|face|mouth)\b.{0,25}\b(?:swell\w*|swollen|closing|tight\w*)\b|\b(?:swell\w*|swollen)\b.{0,15}\b(?:throat|tongue|lips?|face)\b/,
  /\banaphyla\w*|\b(?:having|having an?|got an?|severe|bad) (?:severe |bad |serious )?allergic (?:reaction|attack)\b|\bchoking on\b|\bis choking\b/,
  /\b(?:saans|sans) (?:nahi|nahin|nhi)\b.{0,15}|\bgala (?:sooj|suj|band ho)\w*/,
];
/** Someone may be in danger right now. Code answers, at once, because no model may get this wrong. */
export const emergency = (text: string): boolean => { const read = `${plain(text)}\n${romanise(plain(text)).toLowerCase()}`; return NOW_ILL.some((p) => p.test(read)); };

/** Things Genie's model must never say, whatever it was told: only code knows these, or nobody here does. */
const NEVER_SAY = [
  /https?:|www\.|\b[\w-]+\.(?:com|in|net|org|io|co|xyz|app|example)\b|\S+@\S+|(?:\d[ -]?){10,}/i, // links and contacts
  // Dead ends and made-up news. Code places, cancels and tracks orders, so a model that says otherwise misleads people.
  /\b(?:can ?not|can't|unable to|not able to)\b.{0,25}\b(?:place|cancel|track|confirm)\b|\border\w*\b.{0,20}\bnahi (?:kar )?sak\w*|\bcheck ?out\b|\b(?:customer|our) (?:support|care)\b|\b(?:in|on|through|app mein|app me)\b.{0,30}\b(?:the app|app|screen)\b.{0,20}\b(?:confirm|complete|finish)|\b(?:confirm|complete|finish|finali[sz]e)\b.{0,40}\b(?:in|on|through) (?:the |your )?(?:app|screen|cart)\b|\b(?:being|is) prepared\b|\bin the kitchen\b|\bout for delivery\b/i,
  /\b(?:otp|cvv|passwords?|card (?:number|details)|upi (?:id|pin)|bank details|net ?banking)\b/i, // no payment details are ever needed
  /\b(?:discounts?|coupons?|promo(?: code)?s?|cashback|refund\w*|vouchers?|(?:for|completely|totally) free|free of (?:cost|charge)|on the house)\b/i,
  // Promises about allergies and health. The server filters the dishes, and only code words what that means.
  /\b(?:allergen|nut|peanut|dairy|lactose|gluten|egg|soy|shellfish)[- ]free\b|\b(?:contains?|has|have|with) (?:no|zero) (?:\w+ )?(?:allergens?|(?:pea)?nuts?|dairy|milk|gluten|eggs?|soy|shellfish|fish|sesame)\b|\b(?:safe|fine|ok(?:ay)?|suitable) (?:for|with) .{0,30}\b(?:allerg\w*|diabet\w*|pregnan\w*|intoleran\w*)\b|\bsafe to eat\b|\bguarantee\w*\b|\b(?:cures?|heals?|treats?) (?:your|the|any|diabetes|cancer|fever)\b/i,
];
/** False for a sentence that has to be left out. A question about food is harmless, one about a password is not. */
export const maySay = (sentence: string): boolean => !NEVER_SAY.some((p, i) => p.test(sentence) && !(i === NEVER_SAY.length - 1 && /\?\s*$/.test(sentence)));

/** A name from our catalogue, before an AI reads it. Restaurants write these themselves. */
export const asData = (name: string): string => (screen(name).length ? "(name left out)" : name.replace(/[<>{}\p{C}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80));

const RUN = 6;
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const runs = (text: string) => { const w = wordsOf(text); return w.slice(RUN - 1).map((_, i) => w.slice(i, i + RUN).join(" ")); };

/** Finds sentences that repeat our own instructions word for word. */
export function leakFinder(secret: string): (sentence: string) => boolean {
  const known = new Set(runs(secret));
  return (sentence) => runs(sentence).some((r) => known.has(r));
}
