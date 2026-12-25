import { MAX_QUANTITY } from "@/core/constants";
import { isKnownAllergen } from "@/core/policy";
import type { HistoryQuestion, Period } from "@/core/history";
import { normaliseAllergens } from "@/core/profile";
import type { Limits } from "./state";

/** Reads simple messages in code, so most turns need no LLM call. English and common Hinglish. */

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dozen: 12, couple: 2,
  ek: 1, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5,
};
const NUMBER = "\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|ek|teen|chaa?r|paa?nch";
const toNumber = (s: string): number => NUMBER_WORDS[s] ?? Number(s);
const ORDINALS: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, sixth: 6, "6th": 6, last: -1, pehla: 1, pehli: 1, dusra: 2, dusri: 2, teesra: 3, teesri: 3 };

export type Command =
  | { kind: "yes" } | { kind: "no" } | { kind: "track" } | { kind: "cancel_order" } | { kind: "view_cart" } | { kind: "clear_cart" }
  | { kind: "preview" } | { kind: "greeting" } | { kind: "another" }
  | { kind: "pick"; index: number } | { kind: "quantity"; quantity: number; target?: string } | { kind: "more"; quantity: number }
  | { kind: "usual"; restaurant?: string; last?: boolean } | { kind: "history"; question: HistoryQuestion }
  | { kind: "remember"; liking: "like" | "dislike"; what: string } | { kind: "forget"; what?: string }
  | { kind: "remove"; target?: string } | { kind: "swap"; target?: string; by: "less_spicy" | "spicier" | "cheaper" };

const YES = /^(yes|yess+|y|yeah|yep|yup|ok|okay|sure|confirm(ed)?|correct|go ahead|do it|(yes |ok |okay )?(please )?(place|confirm) (it|the order|my order|this order|order)|order it|haan?( ?ji)?|ji haan?|theek hai|thik hai|kar do|order kar do|mangwa do)( please| bhai| do it| go ahead)?$/;
const HINGLISH_YES = /^(?:(?:yes|haan?|ji|haan? ji|ji haan?|ok|okay|theek hai|thik hai|bilkul) )(?:bilkul )?(?:order )?(?:kar do|karo|kar dijiye|mangwa do|laga do|confirm kar do|place kar do|theek hai)$/;
const NO = /^(no|nope|nah|nahi|nahin|not now|not yet|don'?t( order)?( it)?|stop|wait|mat karo|rehne do|no thanks?( you)?|never ?mind)$/;

export const tidy = (text: string): string =>
  text.toLowerCase().replace(/[’`]/g, "'").replace(/[!?.,;:]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();

export function parseCommand(raw: string): Command | null {
  const t = tidy(raw);
  if (YES.test(t) || HINGLISH_YES.test(t)) return { kind: "yes" };
  if (NO.test(t)) return { kind: "no" };
  if (/^(hi+|hello|hey|namaste|help|what can you do|good (morning|afternoon|evening))( there| genie)*$/.test(t)) return { kind: "greeting" };
  if (/^(cancel|cancel it|cancel (my|the|this) (last )?order|(my |the )?order cancel( kar do| karo)?|please cancel (my|the) order)$/.test(t)) return { kind: "cancel_order" };
  if (/^(please )?(track( (it|my order|the order|order))?|where('s| is) (my|the) (order|food)( now)?|(what('s| is) the )?(order )?status( of my order)?|(mera )?(order|khana) (kahan|kaha) hai)$/.test(t)) return { kind: "track" };
  if (/^((show|view|see|check|open|what('s| is) in) )?(me )?(my |the )?cart( please)?$/.test(t)) return { kind: "view_cart" };
  if (/^(empty|clear) (my |the )?cart$/.test(t)) return { kind: "clear_cart" };
  if (/^(checkout|check out|preview( order)?|order now|that'?s (all|it)|i'?m done|done)$/.test(t)) return { kind: "preview" };
  if (/^(show me )?(something else|another( one)?|a different one|other options?|more options?|kuch aur( dikhao)?)( please)?$/.test(t)) return { kind: "another" };

  const past = parseHistory(t);
  if (past) return past;
  const likes = t.match(/^(?:please )?(?:remember|note|yaad rakh(?:na|o)?)(?: that)? i (?:really )?(don't like|do not like|hate|dislike|love|like|prefer)(?: eating)? (.+)$/);
  if (likes) return { kind: "remember", liking: /^(love|like|prefer)$/.test(likes[1]!) ? "like" : "dislike", what: likes[2]! };
  const forget = t.match(/^(?:please )?forget (?:(?:that )?i (?:really )?(?:don't like|do not like|don't eat|hate|dislike|love|like|prefer) (.+)|(?:all )?my (?:saved )?(?:tastes|likes|dislikes|preferences)(?: and dislikes)?)$/);
  if (forget) return { kind: "forget", what: forget[1] };

  const pick = t.match(/^(?:i(?:'ll| will)? (?:take|want|have) |give me |add |order )?(?:the )?(\w+)(?: (?:one|option|wala|wali))?(?: (?:please|chalega|chalegi|dedo|de do|dena|do|kar do))?$/);
  if (pick && Object.hasOwn(ORDINALS, pick[1]!)) return { kind: "pick", index: ORDINALS[pick[1]!]! };
  const option = t.match(/^(?:i(?:'ll| will)? take |add )?(?:option|number|no|#) ?#?(\d)(?: please)?$/) ?? t.match(/^(\d)$/);
  if (option) return { kind: "pick", index: Number(option[1]) };

  const more = t.match(new RegExp(`^(?:add )?(${NUMBER}) more(?: of (?:it|them|those|that))?(?: please)?$`)) ?? t.match(/^(ek) aur$/);
  if (more) return { kind: "more", quantity: toNumber(more[1]!) };
  if (/^(double it|make it double)$/.test(t)) return { kind: "quantity", quantity: 2 };
  const quantity =
    t.match(new RegExp(`^(?:please |actually )?(?:make|change) (?:it|that|them|this|the (.+?)|(.+?))(?: to)? (${NUMBER})(?: plates?| portions?)?(?: please)?$`)) ??
    t.match(new RegExp(`^(?:i(?:'d)? (?:want|need|like) |only |just )?()()(${NUMBER}) (?:of (?:it|them|those|these)|plates?|portions?|chahiye)(?: please)?$`)) ??
    t.match(/^(?:isko|ise|inko)()() (ek|do|teen|chaa?r|paa?nch|\d+) (?:kar|bana) do$/);
  if (quantity) {
    const word = quantity[3]!;
    return { kind: "quantity", quantity: word === "do" ? 2 : toNumber(word), target: quantity[1] || quantity[2] || undefined };
  }

  const by = /\b(less spicy|milder|not so spicy|kam teekha)\b/.test(t) ? "less_spicy" : /\b(spicier|more spicy|zyada teekha)\b/.test(t) ? "spicier" : /\b(cheaper|less expensive|sasta)\b/.test(t) ? "cheaper" : null;
  if (by) {
    const swap = t.match(/^(?:please |can you )?(?:swap|replace|change|switch|exchange) (?:out )?(?:the |my |that |this )?(.+?) (?:for|with|to|by) /);
    if (swap) return { kind: "swap", by, target: /^(it|that|this)$/.test(swap[1]!) ? undefined : swap[1] };
    if (t.split(" ").length <= 5) return { kind: "swap", by };
  }
  const remove = t.match(/^(?:please )?(?:remove|delete|drop|take out|hata do) (?:the |my )?(.+?)(?: from (?:my |the )?cart)?(?: please)?$/) ?? t.match(/^(?:the )?(.+?) hata do$/);
  if (remove) return { kind: "remove", target: /^(it|that|this)$/.test(remove[1]!) ? undefined : remove[1] };
  return null;
}

const PERIODS: [RegExp, Period][] = [
  [/^(?:today|aaj)$/, "today"], [/^yesterday$/, "yesterday"], [/^this week$/, "this_week"], [/^last week$/, "last_week"],
  [/^(?:this month|is mahine)$/, "this_month"], [/^(?:last month|pichle mahine)$/, "last_month"], [/^(?:so far|in total|in all|ever|till now|last time|before)?$/, "all"],
];

/** Questions about past orders and "the usual". Anything with extra words is left to the model. */
function parseHistory(t: string): Command | null {
  const usual = t.match(/^(?:(?:please )?(?:get me|give me|order|repeat|i want|i'll have|send) )?(?:my|the|your)? ?usual(?: order| wala)?(?: from (.+?))?(?: please)?$/);
  if (usual) return { kind: "usual", restaurant: usual[1]?.replace(/'s$/, "") };
  if (/^(?:(?:repeat|order|reorder) (?:my |the )?last order(?: again)?|(?:the )?same (?:as|like) last time|same again|my last order again|(?:wahi )?pichl[ai] (?:baar )?(?:wala|wali)(?: order)?(?: kar do)?|wahi (?:wala|order)(?: kar do)?)(?: please)?$/.test(t)) return { kind: "usual", last: true };

  const asks: [RegExp, HistoryQuestion["measure"]][] = [
    [/^how much (?:did|have|do) i (?:spend|spent)(?: on (?:food|orders))?(?: (.+))?$/, "spend"], [/^(?:maine )?kitna kharcha? (?:kiya|hua)(?: (.+))?$/, "spend"],
    [/^how many (?:orders|times) (?:did|have) i (?:placed?|made?|ordered|order)(?: (.+))?$/, "count"],
    [/^what (?:did|have) i (?:order|ordered)(?: (.+))?$/, "list"], [/^(?:show |see )?(?:me )?(?:my )?(?:past orders|previous orders|old orders|order history)(?: (.+))?$/, "list"],
    [/^what do i (?:usually )?order(?: the)? most(?: often)?$/, "top_dishes"], [/^where do i (?:usually )?order(?: from)?(?: the)? most(?: often)?$/, "top_restaurants"],
  ];
  for (const [re, measure] of asks) {
    const m = t.match(re);
    const period = m && PERIODS.find(([words]) => words.test(m[1] ?? ""))?.[1];
    if (period) return { kind: "history", question: { measure, period } };
  }
  return null;
}

const FOOD_WORD = "(?!min|hour|hr|rs\\b|rupee|people|person|star|k\\b)[a-z]{3,}";

/** Removes each phrase it understands and returns what is left, so the rest can be searched for. */
export function extractLimits(raw: string): { limits: Limits; quantity?: number; rest: string } {
  let t = ` ${raw.toLowerCase().replace(/[’`]/g, "'").replace(/,(?=\d{3}\b)/g, "").replace(/[!?.,;:]+(?=\s|$)/g, " ")} `;
  const limits: Limits = {};
  const allergens = new Set<string>();
  const take = (re: RegExp, use: (m: RegExpMatchArray) => boolean | void) => {
    t = t.replace(re, (...args) => {
      const m = args.slice(0, args.findIndex((a) => typeof a === "number")) as unknown as RegExpMatchArray;
      return use(m) === false ? m[0]! : " ";
    });
  };

  take(/\b(?:(?:that )?(?:arrives?|delivered|reach(?:es)?|ready|comes?)(?: here)? )?(?:in|within|under|by|max)?\s*(\d{1,3})\s*(?:-\s*)?(minutes?|mins?|hours?|hrs?)\b(?: me(?:in|i|n)?\b)?/g, (m) => {
    limits.maxEta = Number(m[1]) * (m[2]!.startsWith("h") ? 60 : 1);
  });
  take(/\b(?:in |within )?half an hour\b/g, () => void (limits.maxEta = 30));
  take(/\b(?:in |within )an hour\b/g, () => void (limits.maxEta = 60));

  const money = (m: RegExpMatchArray) => {
    const n = Number(m[1]);
    if (n < 20) return false;
    limits.maxTotal = n;
  };
  take(/\b(?:under|below|less than|maximum|max|up ?to|within|not more than|no more than|at most|budget(?: of| is)?|for)\s*(?:₹|rs\.?|inr)\s*(\d{2,6})\b(?:\s*(?:rupees|rs|bucks))?/g, money);
  take(/\b(?:under|below|less than|maximum|max|up ?to|within|not more than|no more than|at most|budget(?: of| is)?)\s*(\d{2,6})\b(?:\s*(?:rupees|rs|bucks))?/g, money);
  take(/(?:₹|\brs\.?)?\s*(\d{2,6})\s*(?:rupees |rs |rupaye )?(?:se kam|ke andar|ke under|tak)\b(?: ka| ki| me| mein)?/g, money);
  take(/(?:₹|\brs\.?|\binr)\s*(\d{2,6})\b/g, money);
  take(/\b(\d{2,6})\s*(?:rupees|rupaye|bucks)\b/g, money);

  // Denials first, on either side of the word: "not at all spicy", "bilkul teekha nahi".
  take(/\b(?:not|no|nothing|without|avoid|never|non|(?:don't|do not) want|isn't|shouldn't be)[ -](?:(?:at all|too|very|so|that|really|overly|much|any|anything|it|to be) )*(?:spicy|spice|spices|teekha|teekhi|mirchi|chilli(?! paneer))\b/g, () => void (limits.maxSpice = 2));
  take(/\b(?:(?:bilkul|zyada|jyada|bahut|itna|koi) )*(?:spicy|spice|teekha|teekhi|mirchi)(?: (?:bilkul|zyada|jyada|khana|wala))* (?:nahi|nahin|nai|mat)\b/g, () => void (limits.maxSpice = 2));
  take(/\b(?:less spicy|mild(?:er)?|kam (?:spicy|teekha|teekhi|mirchi))\b/g, () => void (limits.maxSpice = 2));
  take(/\b(?:very|extra|really|super|bahut) (?:spicy|teekha|teekhi|hot)\b/g, () => void (limits.minSpice = 4));
  take(/\b(?:spicy|teekha|teekhi|chatpata)\b/g, () => void (limits.minSpice = 3));

  take(/\bnot allergic to [a-z ]+/g, () => {});
  const known = (words: string, keepUnknown: boolean): boolean => {
    const list = words.split(/\s*(?:,|\band\b|\bor\b|&|\/)\s*/).map((w) => w.trim()).filter(Boolean);
    const found = normaliseAllergens(list);
    if (!keepUnknown && !found.every(isKnownAllergen)) return false;
    for (const a of found) allergens.add(a);
    return found.length > 0;
  };
  take(/\b(?:i )?(?:don't|do not|can't|cannot|never) eat (?:any )?(?:meat|non[ -]?veg(?:etarian)?)\b/g, () => void (limits.vegOnly = true));
  // Hinglish puts these words after the food: "doodh se allergy hai", "moongphali mat dalna".
  const several = (words: string) => words.replace(/ (?:aur|ya) /g, " and ");
  take(/\b[a-z]+ se (?:mujhe )?(?:koi )?(?:allergy|allergic) (?:nahi|nahin|nai)\b(?: hai)?/g, () => {});
  take(/\b((?:tree )?[a-z]+(?: (?:aur|and|ya|or) (?:tree )?[a-z]+)*) se (?:mujhe )?(?:allergy|allergic)\b(?: hai)?/g, (m) => known(several(m[1]!), true));
  take(/\b(?:allergy|allergic) (?:hai |hoon |hu )?((?:tree )?[a-z]+) se\b/g, (m) => known(m[1]!, true));
  // In "dosa aur moongphali mat dalna" only the last food may be meant, so the known allergens in the list all count and the rest stays.
  const after = "(?: bilkul)? (?:mat|nahi|nahin|nai)\\b(?: (?:dalna|daalna|dalo|daalo|chahiye|khata|khati|khana|dena|hona|ho))?";
  take(new RegExp(`\\b((?:tree )?[a-z]+(?: (?:aur|and|ya|or) (?:tree )?[a-z]+)*)${after}`, "g"), (m) => {
    const words = several(m[1]!).split(/ (?:and|or) /);
    return words.filter((w) => known(w, false)).length === words.length;
  });
  take(new RegExp(`\\b((?:tree )?[a-z]+)${after}`, "g"), (m) => known(m[1]!, false));
  // "mushroom mat dalna" becomes "without mushroom", which the search understands.
  t = t.replace(/\b([a-z]{3,}) (?:mat|nahi|nahin|nai) (?:dalna|daalna|dalo|daalo|khata|khati)\b/g, (all, food: string) => (FILLER.has(food) ? all : `without ${food}`));
  // A stated allergy counts even when we have no data on it: the policy engine then blocks what it cannot verify.
  take(/\b(?:i(?:'m| am| have)?(?: an?)? )?(?:allerg(?:ic|y) (?:to|from)|can(?:'t|not) (?:eat|have)|intolerant to)\s+((?:tree )?[a-z]+(?:(?: and | or |, ?| & )(?:tree )?[a-z]+)*)/g, (m) => known(m[1]!, true));
  take(/\b(?:i )?(?:don't|do not|never) (?:eat|have)\s+((?:tree )?[a-z]+(?:(?: and | or | & )(?:tree )?[a-z]+)*)/g, (m) => known(m[1]!, false));
  take(/\b((?:tree )?[a-z]+)[ -](?:allergy|allergies|intolerance|intolerant)\b/g, (m) => known(m[1]!, true));
  take(/\b((?:tree )?[a-z]+)[ -]free\b/g, (m) => known(m[1]!, false));
  take(/\b(?:no|without|avoid|bina)\s+((?:tree )?[a-z]+(?:(?: and | or | & )(?:tree )?[a-z]+)*)/g, (m) => known(m[1]!, false));

  take(/\b(?:i(?:'m| am) )?(?:a )?(?:pure )?vegan\b/g, () => {
    limits.vegOnly = true;
    for (const a of ["dairy", "egg"]) allergens.add(a);
  });
  take(/\b(?:i(?:'m| am) )?(?:a )?jain(?: food)?\b/g, () => void (limits.jain = true));
  take(/\b(?:i(?:'m| am) )(?:a )?(?:pure )?(?:veg|vegetarian)\b|\b(?:pure |a )?vegetarian\b/g, () => void (limits.vegOnly = true));
  if (allergens.size) limits.excludeAllergens = [...allergens].sort();

  let quantity: number | undefined;
  const count = (n: number) => {
    if (!Number.isInteger(n) || n < 1 || n > MAX_QUANTITY) return false;
    quantity ??= n;
  };
  // "do" is two at the start of a Hinglish order ("do biryani"), "give" at the end of one, and neither in "do you have".
  take(/^ (?:mujhe |humein |bhai )?do (?!you\b|the\b|they\b|not\b|any\b|that\b|this\b|have\b|some\b|your\b|people\b|anything\b|something\b)(?=[a-z]{3,})/g, () => count(2));
  take(new RegExp(`\\bfor (${NUMBER})(?: people| persons?| of us| friends)?\\b`, "g"), (m) => count(toNumber(m[1]!)));
  take(new RegExp(`\\b(${NUMBER})\\s*(?:x|plates? of|portions? of|orders? of)?\\s+(?=${FOOD_WORD})`, "g"), (m) => (/house|junction|hub|corner/.test(t.slice(Math.max(0, t.indexOf(m[0]!) - 12), t.indexOf(m[0]!))) ? false : count(toNumber(m[1]!))));

  return { limits, quantity, rest: t.replace(/\s+/g, " ").trim() };
}

const CUISINES: [RegExp, string][] = [
  [/\bsouth indian\b/, "South Indian"], [/\bnorth indian\b/, "North Indian"], [/\b(?:indo[ -])?chinese\b/, "Chinese"],
  [/\bstreet food\b/, "Street Food"], [/\bsea ?food\b/, "Seafood"], [/\bhealthy\b/, "Healthy"],
];

/** Words that say when, who or how to order, but not what. */
const FILLER = new Set(
  "order get give me us i i'm im am want need would like love have some something anything someone nice good tasty yummy great food khana khaana meal lunch dinner supper tonight today now please pls can could you your we my our for the a an of to from in at on and or with that this it is are be do kuch chahiye mujhe mangwa mangao dikhao bhai yaar ka ki ke hai office home party friends family people persons everyone hungry feel feeling craving quick quickly fast urgent asap whatever they recommend recommended best top popular show find suggest suggestion recommend search looking look options option what which any available really very just also actually maybe let's lets try place whole total order's deliver delivered delivery arrives than less more around about near nearby by kar karo do dijiye dedo mangwa mangao khilao mein tak wala wali sa si se hi bhi to toh na please abhi zara thoda order remember note rakhna rakho".split(" "),
);

export type FoodRequest = { subject: string; cuisine?: string; restaurant?: string; browsing: boolean };

export function parseFoodRequest(rest: string): FoodRequest {
  let t = ` ${rest} `;
  const browsing = /\b(show|find|suggest|recommendations?|options?|what|which|any|list|browse|search|dikhao|menu)\b/.test(t);
  const restaurant = t.match(/\bfrom (?:the )?([a-z][a-z' ]*? \d{1,3})\b/)?.[1];
  if (restaurant) t = t.replace(restaurant, " ");
  let cuisine: string | undefined;
  for (const [re, name] of CUISINES) {
    if (re.test(t)) {
      cuisine = name;
      t = t.replace(re, " ");
      break;
    }
  }
  const words = t.match(/[\p{L}\p{N}'-]+/gu) ?? [];
  // "without onion" stays whole, so the search can say it could not check for onion.
  const subject = words.filter((w) => !FILLER.has(w)).join(" ");
  return { subject, cuisine, restaurant, browsing };
}
