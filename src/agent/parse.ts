import type { Topic } from "@/core/support";
import { OFFERS, type Payment } from "@/core/checkout";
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
/** What people type as an amount, also when we cannot serve it, so the reply can say why. */
const AMOUNT = NUMBER.replace("\\d{1,3}", "-?\\d{1,4}");
const toNumber = (s: string): number => NUMBER_WORDS[s] ?? Number(s);
const ORDINALS: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, sixth: 6, "6th": 6, last: -1, pehla: 1, pehli: 1, dusra: 2, dusri: 2, doosra: 2, doosri: 2, teesra: 3, teesri: 3, chautha: 4, chauthi: 4, paanchva: 5, aakhri: -1 };

export type Command =
  | { kind: "yes" } | { kind: "no" } | { kind: "track" } | { kind: "cancel_order" } | { kind: "view_cart" } | { kind: "clear_cart" }
  | { kind: "preview" } | { kind: "greeting" } | { kind: "thanks" } | { kind: "bye" } | { kind: "unclear" }
  /** Swap to the next choice, or show the other choices. */
  | { kind: "another" } | { kind: "others" }
  /** How long the food in the cart takes. */
  | { kind: "eta"; within?: number }
  /** Whether we deliver to a place. */
  | { kind: "area"; place: string }
  | { kind: "pick"; index: number } | { kind: "quantity"; quantity: number; target?: string } | { kind: "more"; quantity: number }
  | { kind: "usual"; restaurant?: string; last?: boolean; /** "less spicy", "without the naan": what should differ this time. */ change?: string }
  /** When it should arrive. Without a time Genie asks, and null means as soon as possible. */
  | { kind: "schedule"; at?: Date | null } | { kind: "history"; question: HistoryQuestion }
  | { kind: "remember"; liking: "like" | "dislike"; what: string } | { kind: "forget"; what?: string }
  /** Something for the kitchen. Without text, they only said that they want to add one. */
  | { kind: "note"; text?: string }
  /** Where the food goes. `to` is a name they gave, and `add` means a new address. */
  | { kind: "address"; to?: string; add?: boolean }
  /** Customer care. Without a topic Genie asks what went wrong. `call` means that they want to talk to somebody. */
  | { kind: "help"; topic?: Topic; message?: string; call?: boolean; /** Something that has no button. */ other?: boolean } | { kind: "tickets" }
  | { kind: "rate"; stars?: number; comment?: string; orderId?: string }
  | { kind: "pay"; by?: Payment }
  /** Without a code, they ask what there is. An empty code takes the offer away. */
  | { kind: "offer"; code?: string }
  | { kind: "remove"; target?: string } | { kind: "swap"; target?: string; by: "less_spicy" | "spicier" | "cheaper" | "faster" };

const YES = /^(yes|yess+|y|yeah|yep|yup|ok|okay|sure|confirm(ed)?|correct|go ahead|do it|(yes |ok |okay )?(please )?(place|confirm) (it|the order|my order|this order|order)|order it|haan?( ?ji)?|ji haan?|theek hai|thik hai|kar do|order kar do|mangwa do)( please| bhai| do it| go ahead)?$/;
const HINGLISH_YES = /^(?:(?:yes|haan?|ji|haan? ji|ji haan?|ok|okay|theek hai|thik hai|bilkul) )(?:bilkul )?(?:order )?(?:kar do|karo|kar dijiye|mangwa do|laga do|confirm kar do|place kar do|theek hai)$/;

/** Opens a firm yes. "Great" and "perfect" are not here: people also say them before "but". */
const FIRM_YES = /^(?:yes+|yeah|yep|yup|ya|ok(?:ay)?|sure|haan?|han|ji|bilkul|the+k hai|thik hai|absolutely|definitely|of course|confirm(?:ed)?)\b/;
const PLACE_IT = /\b(?:(?:place|confirm|book|complete|finali[sz]e) (?:it|this|that|(?:the |my |this )?order)|go ahead|proceed|order (?:it|this|that)|check ?out|(?:sounds|looks) (?:good|great|perfect|fine)|works for me|that works|i(?: am|'m) sure|i (?:agree|confirm)|do it|(?:kar|bhej|mangwa|mangva|laga|de) ?(?:do|dijiye|dena)|(?:order|place|ples|confirm|check ?out) karo)\b/;
/** The only words a yes may contain. Anything else, such as a number, a dish, "but" or "not", could be a change, so it is no yes. */
const YES_WORDS = new Set(
  "let's lets ples pleez pliz kanpharm kanpharma konpharm kanfarm yes yess yeah yep yup ya ok okay sure absolutely definitely of course i i'm i'll we we'll am is it it's its that's this that the my our order bill total all everything right correct good great fine perfect perfectly amount sounds looks works work for me us you can could will would like want to please pls kindly just go ahead do place confirm confirmed book complete finalize finalise proceed checkout check out agree now then so and very much thanks thank genie bhai yaar haan han haa ha ji bilkul theek thik theekh hai sahi ekdum pakka wahi yahi ye yeh isko ise bas order kar karo dijiye dena bhej mangwa mangva laga de mera meri".split(" "),
);
/**
 * A yes to a question Genie has just asked, in someone's own words. `onlyDish` is the one dish on the bill, if there
 * is just one: "yes, go ahead with the masala dosa" is a yes to that bill, and a change to any other.
 */
export function agrees(raw: string, onlyDish?: string): boolean {
  let t = readEmoji(tidy(raw));
  if (onlyDish) {
    const named = new RegExp(`(?:\\b(?:with|for) )?(?:\\b(?:just|only) )?(?:\\bthe )?\\b${onlyDish.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "")}\\b`, "u");
    if (!named.test(t)) return false;
    t = t.replace(named, " ").replace(/\s+/g, " ").trim();
  }
  const firm = FIRM_YES.test(t);
  const act = PLACE_IT.test(t);
  if (!firm && !act) return false;
  if (raw.includes("?") && !firm) return false; // "can you confirm the order?" asks something
  if (/\bthank/.test(t) && !act) return false; // "okay, thank you so much" ends a talk
  if (/\b(?:is|will|can|could|would) (?:it|this|that|i|you|we|the|my)\b/.test(t) && !act) return false; // "ok is it good"
  // "do" is also two in Hindi: "haan, do order kar do".
  if (/\bdo\b(?! it)/.test(t.replace(/\b(?:kar|bhej|mangwa|mangva|laga|de) ?do\b|\b(?:please|just|yes) do\b/g, " "))) return false;
  return t.split(/[^\p{L}\p{N}']+/u).filter(Boolean).every((w) => YES_WORDS.has(w));
}
/** Starts with a yes and asks for no change, but has words we cannot place. Worth asking once more. */
export const almostAgrees = (raw: string): boolean => {
  const t = tidy(raw);
  return FIRM_YES.test(t) && !/\b(?:but|except|instead|change|swap|replace|add|also|too|more|less|without|remove|extra|make|no|not|don't|nahi|different|another|other|cheaper|faster|with|aur|lekin|par)\b|\d/.test(t);
};
/** "My plans changed, can you please cancel the order I just placed?" Questions about cancelling are left alone. */
const wantsToCancel = (t: string): boolean =>
  /\bcancel (?:(?:it|that|this)(?! \w*(?:dosa|dish|item|one)\b)|everything|(?:(?:the|my|this|that|whole|entire|last|latest) ){0,2}order)\b|\border (?:ko )?cancel (?:kar|kr)/.test(t) &&
  !/\b(?:don't|do not|not|never|if|how|when|later|fees?|charges?|policy|possible|still|why|without|instead|but|mat|and (?:then )?(?:order|get|add|i want))\b/.test(t) && !/^(?:can|may|could) i\b/.test(t);
const NO = /^(no|nope|nah|nahi|nahin|not now|not yet|don'?t( order)?( it)?|stop|wait|mat karo|rehne do|no thanks?( you)?|never ?mind)( yaar| bhai)?$/;

export const tidy = (text: string): string =>
  text.toLowerCase().replace(/[’`]/g, "'").replace(/[!?.,;:]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();

/** An emoji alone is an answer. Beside words, it is decoration. */
function readEmoji(t: string): string {
  const plain = t.replace(/[\u{1F3FB}-\u{1F3FF}\uFE0F]/gu, "");
  const words = plain.replace(/👍|👌|✅|👎|❌|🙏/gu, " ").replace(/\s+/g, " ").trim();
  if (words) return words;
  if (/^(?:👍|👌|✅|\s)+$/u.test(plain)) return "yes";
  if (/^(?:👎|❌|\s)+$/u.test(plain)) return "no";
  return /^(?:🙏|\s)+$/u.test(plain) ? "thanks" : plain;
}

const HERE = "(?: here| to me| delivered| home)?";
const IN_MINUTES = "(?:in|within|under) (\\d{1,3}) ?(min|mins|minutes?|hours?|hrs?)";
const CAN_IT = [
  new RegExp(`^(?:can|could|will) (?:i|we) (?:get|have) (?:it|this|that|them|(?:my|the) (?:order|food))${HERE} ${IN_MINUTES}$`),
  new RegExp(`^(?:can|could|will) (?:you|it|this|that|they|(?:my|the) (?:order|food)) (?:deliver|send|bring|get|be|come|arrive|reach)(?: it| this| that| them)?${HERE} ${IN_MINUTES}$`),
];
const HOW_LONG = /^(?:how (?:long|much time|soon|fast)(?: (?:will|would|does|is|it|this|that|they|my|the|order|food|delivery|take|be|arrive|get|here|come|to|reach|deliver)){0,8}|when will (?:it|they|(?:my|the) (?:order|food)) (?:come|arrive|reach|be here|get here)|kitn[ai] (?:time|der)(?: (?:lagega|lagegi|mein|me|aayega|aayegi)){0,2}|(?:what(?:'s| is) the )?(?:eta|delivery time))$/;

const KITCHEN = "(?:chef|kitchen|cook|restaurant)";
const NOTES = [
  new RegExp(`^(?:please )?(?:(?:add|leave|write) )?(?:a )?note (?:to|for) (?:the )?${KITCHEN}\\s*[:,-]?\\s+(.+)$`, "i"),
  new RegExp(`^(?:please )?(?:tell|ask) (?:the |my )?${KITCHEN} (?:to |that )?(?!if |when |how |what |why |about )(.+)$`, "i"),
  new RegExp(`^(?:please )?${KITCHEN} (?:ko|se) (?:bolo|bol do|bolna|bol dena|batao|bata do|kaho|keh do|likh do) (?:ki )?(.+)$`, "i"),
  /^(?:add (?:a )?)?note\s*[:-]\s*(.+)$/i,
];
const NOTE_WANTED = new RegExp(`^(?:please )?(?:(?:i (?:want|need|have)(?: to)?|can i|let me) )?(?:(?:add|leave|write|give) )?(?:a |an |some )?(?:cooking )?(?:notes?|instructions?)(?: (?:to|for) (?:the )?${KITCHEN})?$|^${KITCHEN} (?:ko|ke liye) (?:ek )?(?:note|message)(?: (?:likho|do|dena hai|bhejo|add karo))?$`);
const NO_NOTE = new RegExp(`^(?:please )?(?:remove|delete|clear|no) (?:the |my |any )?notes?(?: (?:to|for) (?:the )?${KITCHEN})?$|^note (?:hata do|mat bhejo)$`);
const NEW_ADDRESS = /^(?:i want to )?(?:add|save|naya|new|ek naya)(?: (?:a|an))?(?: (?:new|another|naya|delivery))* address(?: (?:please|jodo|add karo|add kar do|add karna hai|dalo))?$/;
const WHICH_ADDRESS = /^(?:please )?(?:(?:can i |i want to )?(?:change|update|choose|switch|pick|show|edit|manage)(?: me)? (?:(?:the|my|delivery|all|saved) )*address(?:es)?|(?:delivery )?address (?:change|badal|badlo|dikhao|badalna|change karna|change kar)(?: (?:do|karo|hai))*|(?:a )?different address|(?:(?:to )?which|kis) address(?: (?:pe|par|is it going to|will it go to))?|where (?:will|is) (?:it|this|my (?:food|order)) (?:go|going|be delivered)(?: to)?|(?:i want to )?(?:send|deliver|gift) (?:it |this |food )?to (?:someone|somebody|a friend)(?: else)?|kisi aur (?:ko|ke liye) (?:bhejna hai|bhejo|bhej do))$/;
const TO_ADDRESS = [
  /^(?:please )?(?:deliver|send|ship)(?: (?:it|this|my order|the order|the food|food))? to (?:my |the )?([\p{L}][\p{L} ]{0,30}?)(?: address)?(?: please| instead)?$/iu,
  /^(?:(?:isko|ise|order|khana) )?([\p{L}][\p{L} ]{0,20}?) (?:pe|par|ke paas|ko) (?:bhejo|bhej do|deliver karo|deliver kar do|bhejna|bhejna hai)$/iu,
];

const CARE = "(?:customer ?(?:care|support|service|executive)|(?:the |your )?(?:support|care|help)(?: ?(?:team|line|desk|centre|center))?|help ?line|(?:an? |the |some )?(?:human|real person|agent|executive|representative|manager))";
const WANTS_CARE = new RegExp(`\\b(?:call|talk|speak|contact|chat|connect|reach|phone|baat)\\b.{0,14}\\b${CARE}\\b|\\b${CARE} (?:ko|se|ka) (?:baat|call|phone|number)|^(?!(?:help|care|support)$)${CARE}(?: (?:number|please|chahiye|ka number))?$`);
const WANTS_HELP = /^(?:(?:please|mujhe|i|i'm|we|there(?:'s| is)|can you|want to|need|have|having|get|give me|raise|file|make|submit|report|a|an|some|any) )*(?:help|problem|issue|complaint|complain|shikayat)(?: (?:with|about|regarding|in|on|for) (?:(?:my|the|this|an?|last) )*(?:order|food|delivery))$|^(?:(?:i|i'm|we|want to|need to|have|having|raise|file|make|submit|report|a|an) )+(?:problem|issue|complaint|complain)$|^(?:mere |mera |meri )?(?:order|khane|delivery) (?:mein|me|ki|ka|ke liye) (?:problem|dikkat|gadbad|shikayat|help)(?: (?:hai|hui|karni hai|chahiye))?$|^(?:mujhe )?shikayat (?:karni hai|hai|karna hai)$/;
const NASTY = "(?:cold|stale|bad|awful|terrible|spoil(?:ed|t)|rotten|burnt|raw|undercooked|soggy|spilled|spilt|leaking|smelly|thanda|thandi|basi|kharab|bekaar|kachcha)";
const CAME = "(?:got|received|came|come|sent|delivered|arrived|gave|aaya|aayi|aa gaya|mila|mili|bheja|bhej diya)";
const FOOD_CAME = "(?:order|food|khana|delivery|parcel|dish|item)";
/** What went wrong with food that was ordered. Strict on purpose: "wrong dish" about an open bill is not a complaint yet. */
const PROBLEMS: [Topic, RegExp][] = [
  ["allergy", /\ballerg\w* (?:problem|issue) (?:with|in) (?:my|the) (?:order|food)\b|^(?:my|the) (?:order|food|dish) (?:had|contained|came with) .*(?:allerg|nuts?\b|milk|dairy|cheese|eggs?\b|fish|prawn|shellfish|gluten|wheat|soy|sesame)/],
  ["missing_item", new RegExp(`\\b(?:dish|dishes|item|items|something|part)\\b.{0,25}\\bmissing\\b(?! out)|\\bmissing\\b.{0,12}\\b(?:from|in) (?:my|the) (?:order|parcel|bag|delivery)|\\bmy order (?:has|had) (?:a |an )?missing|^(?:ek |1 )?(?:dish|item) (?:nahi|nhi) (?:aaya|aayi|mila|mili|tha|thi)$`)],
  ["wrong_item", new RegExp(`\\b${CAME}\\b.{0,12}\\b(?:wrong|galat|different)\\b.{0,10}\\b${FOOD_CAME}|\\b(?:wrong|galat)\\b.{0,3}\\b${FOOD_CAME}\\b.{0,8}\\b${CAME}\\b|\\b${FOOD_CAME} (?:galat|wrong) ${CAME}|\\bmy order (?:has|had) a wrong`)],
  ["late", /^(?:why is |hey |genie )?(?:my |the |mera )?(?:order|food|khana|delivery)(?: is| hai)?(?: so| too| very| running| really| still| bahut)? (?:late|delayed|not here(?: yet)?)(?: (?:hai|ho gaya|ho raha hai|again))?$|^(?:my |the |mera )?(?:order|food|khana)(?: (?:has|still|is|abhi|tak|abhi tak))* (?:not|hasn't|didn't|did not|nahi|nhi) (?:come|arrived?|reached|been delivered|aaya|pahuncha)(?: (?:yet|hai|abhi tak))?$/],
  ["quality", new RegExp(`^(?:my |the |mera )?(?:${FOOD_CAME}|it) (?:was|were|is|came|arrived|tasted|smelled|tha|aaya)(?: (?:so|very|too|all|really|quite|completely|bahut|ekdum))? ${NASTY}(?: (?:tha|thi|hai|aaya))?$|^(?:mera |my )?(?:khana|order|food) (?:bahut |ekdum |was )?${NASTY}(?: (?:tha|thi|hai|aaya|nikla))?$|^(?:my|the) (?:order|food|dish) (?:had|contained|came with) `)],
  ["payment", /\b(?:over ?charged|charged (?:me )?(?:twice|double|extra|too much)|(?:paid|pay) twice)\b|^(?:(?:i|we|want|need|please|give|me|get|can i|my|a|the|mujhe|mera) )*(?:refund|money back|paise wapas)(?: (?:chahiye|karo|kar do|do|please|for (?:my|this|the) order))*$|\bpayment (?:problem|issue)\b/],
];
const STARS = new RegExp(`^(?:(?:i(?:'d| would)? )?(?:give|rate|rating)(?: (?:it|this|that|them|(?:my|the|this) (?:last )?(?:order|food)))?(?: an?)? )?([1-5]|one|two|three|four|five)(?: ?(?:stars?|/ ?5|out of (?:5|five)))(?: rating)?(?: (?:for|to) (?:(tw-[a-z0-9]{6,14})|(?:it|this|(?:my|the|this) (?:last )?(?:order|food))))?(?:\\s*[,.:;!-]+\\s*(.+))?$`, "i");
const RATE_IT = /^(?:rate|rating) (?:(?:it|this|(?:my|the|this) (?:last )?(?:order|food)) )?([1-5])$/;
const WANTS_TO_RATE = /^(?:(?:i|want to|would like to|can i|let me|please|mujhe) )*(?:(?:give|submit|leave|share|write|add) )?(?:a |an |my |some )?(?:order )?(?:feedback|review|rating)(?: (?:for|about|on|to|of) (?:(?:my|the|this|last) )*(?:order|food|it|delivery|restaurant))?(?: (?:dena hai|dena|do|please))?$|^(?:(?:i|want to|can i|let me|please) )*rate (?:(?:my|the|this|last) )*(?:order|food|it|delivery)$/;

function parseCare(raw: string): Command | null {
  const said = raw.trim();
  if (/^⭐{1,5}$/u.test(said.replace(/\uFE0F/g, ""))) return { kind: "rate", stars: [...said.replace(/\uFE0F/g, "")].length };
  const star = said.replace(/[.!]+$/, "").match(STARS);
  if (star) return { kind: "rate", stars: toNumber(star[1]!.toLowerCase()), ...(star[2] && { orderId: star[2].toUpperCase() }), ...(star[3] && { comment: star[3].trim() }) };
  const words = said.match(/^(?:my )?(?:feedback|review|comment)\s*[:,-]\s*(.+)$/i)?.[1];
  if (words) return { kind: "rate", comment: words.trim() };
  const t = tidy(said.replace(/[!?.]+$/, ""));
  const rate = t.match(RATE_IT);
  if (rate) return { kind: "rate", stars: Number(rate[1]) };
  if (WANTS_TO_RATE.test(t)) return { kind: "rate" };
  if (/^(?:(?:show|check|see|status of|what about) )?(?:my |the )?(?:help |support )?(?:tickets?|complaints?)(?: (?:status|ka status))?$/.test(t)) return { kind: "tickets" };
  if (/^i have another problem$/.test(t)) return { kind: "help", other: true };
  const told = said.match(/^(?:help|complaint|problem|issue)\s*[:,-]\s*(.+)$/i)?.[1];
  const about = tidy(told ?? said).replace(/[!?.]+$/, "");
  const topic = about.split(" ").length <= 14 ? PROBLEMS.find(([, re]) => re.test(about))?.[0] : undefined;
  if (topic || told) return { kind: "help", topic: topic ?? "other", message: (told ?? said).trim() };
  if (t.split(" ").length <= 12 && WANTS_CARE.test(t)) return { kind: "help", call: true };
  return WANTS_HELP.test(t) ? { kind: "help" } : null;
}

const SOON = /^(?:please )?(?:(?:send|deliver|bring) (?:(?:it|this|my order|the order|the food) )?(?:now|asap|right away|right now|as soon as possible|immediately)|(?:remove|cancel|clear|forget) the (?:delivery )?(?:time|schedule)|(?:no|any) (?:fixed )?time(?: is fine)?|as soon as possible|abhi (?:bhej|bhejo|bhejna|bhej do|bhej dena))$/;
const LATER = /^(?:(?:please|can i|can you|could you|i want to|i'd like to|i would like to|let me|want to) )*(?:schedule (?:(?:it|this|(?:my|the|this|an?) (?:order|delivery)) ?)?(?:for later)?|(?:send|deliver|order) (?:(?:it|this|the food|my order) )?later|(?:change|set|choose|pick) (?:the |a |my )?(?:delivery )?time|order for later|baad (?:mein|me) (?:bhejna|bhejo|bhej do|chahiye|mangwana hai))$/;

/** What may follow "same as last time". */
const BUT = /[\s,]+(?:(but|lekin|magar|par|only|and|aur)|(without|with|minus|bina))\s+/g;
/** "Same as last time, but less spicy and without the naan": the order to repeat, and what to change about it. */
function parseRepeat(raw: string): Command | null {
  const t = tidy(raw.replace(/,/g, " , ")).replace(/ , /g, ", ");
  for (const m of t.matchAll(BUT)) {
    const old = parseHistory(t.slice(0, m.index).replace(/,/g, " ").replace(/\s+/g, " ").trim());
    const wish = t.slice(m.index + m[0].length).trim();
    if (old?.kind === "usual" && wish) return { ...old, change: m[2] === "with" ? `add ${wish}` : m[2] ? `without ${wish}` : wish };
  }
  return null;
}

export type Change = { kind: "remove"; target: string } | { kind: "quantity"; quantity: number; target?: string } | { kind: "add"; subject: string; quantity: number } | { kind: "then"; command: Command };
/** Splits "less spicy and without the naan" into steps. Words nobody can place come back, so the reply can say so. */
export function parseChanges(raw: string): { changes: Change[]; unclear: string[] } {
  const changes: Change[] = [];
  const unclear: string[] = [];
  for (const part of raw.split(/\s*(?:,|\band\b|\baur\b|\bbut\b)\s*/).filter(Boolean)) {
    const out = part.match(/^(?:without|no|not|minus|skip|leave out|bina|remove|drop)\s+(?:the |any )?(.+)$/) ?? part.match(/^(?:the )?(.+?) (?:mat bhejna|nahi chahiye|hata do)$/);
    const more = part.match(new RegExp(`^(?:add |also |with |make it |make the |plus |extra )*(${NUMBER})\\s*(?:x |plates? of |extra |more )?\\s*(?:of )?(?:the )?([a-z][a-z ]*)$`));
    const add = part.match(/^(?:add|also|plus|extra)\s+(?:an? |some |extra |the )*(.+)$/);
    const command = parseCommand(part);
    if (command && ["swap", "address", "note", "pay", "offer"].includes(command.kind)) changes.push({ kind: "then", command });
    else if (command?.kind === "quantity") changes.push({ kind: "quantity", quantity: command.quantity, target: command.target });
    else if (out) changes.push({ kind: "remove", target: out[1]! });
    else if (more && !/^(?:plates?|portions?|of (?:it|them))$/.test(more[2]!)) changes.push({ kind: /\b(?:add|also|plus|extra|more)\b/.test(part) ? "add" : "quantity", quantity: toNumber(more[1]!), ...(/\b(?:add|also|plus|extra|more)\b/.test(part) ? { subject: more[2]! } : { target: more[2]! }) } as Change);
    else if (add) changes.push({ kind: "add", subject: add[1]!, quantity: 1 });
    else if (/^(?:double(?: it)?|twice)$/.test(part)) changes.push({ kind: "quantity", quantity: 2 });
    else unclear.push(part);
  }
  return { changes, unclear };
}

/** Read before everything else, because a note such as "less spicy" would otherwise look like a wish to swap the dish. */
function parseDelivery(raw: string): Command | null {
  const said = raw.trim().replace(/[!?.]+$/, "");
  const t = tidy(said);
  const code = OFFERS.find((o) => t.includes(o.code.toLowerCase()))?.code;
  if (/^(?:please )?(?:remove|delete|cancel|without|no) (?:the |my |any )?(?:offer|coupon|discount|promo)(?: code)?$/.test(t) || (code && /^(?:remove|cancel) /.test(t))) return { kind: "offer", code: "" };
  if (code && t.split(" ").length <= 6) return { kind: "offer", code };
  const wrong = t.match(/^(?:please )?(?:apply|use|add) (?:the |my )?(?:offer|coupon|promo)(?: code)? ([a-z0-9]{3,20})$|^(?:please )?(?:apply|use) ([a-z]{3,}\d+)$/);
  if (wrong) return { kind: "offer", code: (wrong[1] ?? wrong[2])!.toUpperCase() };
  if (/^(?:(?:are there|do you have|show me|show|is there|got|koi|have you got|what|which|apply|use|add) )?(?:me )?(?:any |the |an? |some )?(?:offers?|coupons?|discounts?|promo codes?)(?: code)?(?: (?:hai|hai kya|do you have|are there|available|today|dikhao|lagao|batao|please))*$/.test(t)) return { kind: "offer" };
  if (/^(?:(?:i(?:'ll| will| want to)?|let me|can i|please) )?(?:pay (?:by|with|using|via|through) (?:upi|gpay|google pay|phonepe|paytm|qr)|(?:upi|gpay|phonepe|paytm)(?: (?:se|karunga|karungi|pay|payment|karna|karo|hai|please)){0,3})$/.test(t)) return { kind: "pay", by: "upi_demo" };
  if (/^(?:(?:i(?:'ll| will| want to)?|let me|can i|please) )?(?:pay (?:by|with|in|using) cash|cash on delivery|cod|cash(?: (?:dunga|dungi|denge|payment|please|se))?)$/.test(t)) return { kind: "pay", by: "cash" };
  if (/^(?:(?:how (?:can|do) i pay|payment (?:options?|methods?)|(?:change|choose) (?:the |my )?payment(?: method)?|kaise pay kar(?:un|na hai|u)))$/.test(t)) return { kind: "pay" };
  if (NO_NOTE.test(t)) return { kind: "note", text: "" };
  if (NOTE_WANTED.test(t)) return { kind: "note" };
  for (const re of NOTES) {
    const m = said.match(re);
    if (m) return { kind: "note", text: m[1]!.trim() };
  }
  if (NEW_ADDRESS.test(t)) return { kind: "address", add: true };
  if (WHICH_ADDRESS.test(t)) return { kind: "address" };
  for (const re of TO_ADDRESS) {
    const to = said.match(re)?.[1];
    if (to && !/^(?:me|us|here|mujhe|hum|yahan|chef|kitchen)$/i.test(to)) return { kind: "address", to };
  }
  return null;
}

export function parseCommand(raw: string): Command | null {
  const care = parseCare(raw);
  if (care) return care;
  const delivery = parseDelivery(raw);
  if (delivery) return delivery;
  const again = parseRepeat(raw);
  if (again) return again;
  const t = readEmoji(tidy(raw));
  if (SOON.test(t)) return { kind: "schedule", at: null };
  if (LATER.test(t)) return { kind: "schedule" };
  if (!/[\p{L}\p{N}]/u.test(t)) return { kind: "unclear" };
  if (YES.test(t) || HINGLISH_YES.test(t)) return { kind: "yes" };
  if (NO.test(t)) return { kind: "no" };
  if (/^(hi+|hello|hey|namaste|help|what can you do|good (morning|afternoon|evening))( there| genie)*$/.test(t)) return { kind: "greeting" };
  if (/^(?:(?:ok|okay|great|nice|cool|perfect) )?(?:thanks?|thank (?:you|u)|thx|shukriya|dhanyavaad|dhanyawad)(?: (?:so|very|much|a lot|again|genie|bhai|yaar)){0,3}$/.test(t)) return { kind: "thanks" };
  if (/^(?:(?:ok|okay) )?(?:bye+|bye bye|good ?bye|good night|see (?:you|ya)|alvida|phir milenge)(?: (?:genie|later|bhai|soon)){0,2}$/.test(t)) return { kind: "bye" };
  if (/^(cancel|cancel it|cancel (my|the|this) (last )?order|(my |the )?order cancel( kar do| karo)?|please cancel (my|the) order)$/.test(t) || wantsToCancel(t)) return { kind: "cancel_order" };
  if (/^(please )?(track( (it|my order|the order|order))?|where('s| is) (my|the) (order|food)( now)?|(what('s| is) the )?(order )?status( of my order)?|(mera )?(order|khana) (kahan|kaha)( tak)? (hai|pahuncha|aaya)|(mera )?(order|khana) kab (tak )?(aayega|aaega|ayega|pahunchega)|(mere )?order ka status( kya hai| batao)?)( please)?$/.test(t)) return { kind: "track" };
  if (/^((show|view|see|check|open|what('s| is) in) )?(me )?(my |the )?cart( please)?$|^(?:mera |meri )?cart (?:dikhao|dikha do|dikhaiye|mein kya(?: kya)? hai|me kya(?: kya)? hai)$/.test(t)) return { kind: "view_cart" };
  if (/^(?:(?:what(?:'s| is) )?(?:the |my )?(?:total|bill)(?: amount| price| cost)?(?: now)?|how much (?:is (?:it|that|this|the total|my cart|my order)|(?:does|will) (?:it|that|this) cost)|kitna hua|kitne ka (?:hai|hua))$/.test(t)) return { kind: "view_cart" };
  for (const re of CAN_IT) {
    const m = t.match(re);
    if (m) return { kind: "eta", within: Number(m[1]) * (m[2]!.startsWith("h") ? 60 : 1) };
  }
  if (HOW_LONG.test(t)) return { kind: "eta" };
  const area = t.match(/^(?:(?:do|can|will|could) you (?:guys )?(?:deliver|send(?: food)?|come|order)|(?:is|are) (?:delivery|you) available) (?:to|in|at) (?!\d)([a-z][a-z ]{1,40})$/);
  if (area) return { kind: "area", place: area[1]! };
  if (/^(?:(?:empty|clear) (?:my |the )?cart|(?:remove|delete|clear) (?:everything|all|it all|all of (?:it|them))|(?:mera )?cart (?:khali|saaf|clear) (?:karo|kar do|kar dijiye)|(?:sab|sab kuch) hata (?:do|dijiye))$/.test(t)) return { kind: "clear_cart" };
  if (/^(checkout|check out|preview( order)?|order now|that'?s (all|it)|i'?m done|done)$/.test(t)) return { kind: "preview" };
  if (/^(?:(?:no|nope|nahi) )?(?:show me )?(?:something else|another(?: one)?|a different one|kuch aur)(?: please)?$/.test(t)) return { kind: "another" };
  if (/^(?:(?:no|nope|nahi) )?(?:not (?:this|that)(?: one)?|i (?:don't|do not) (?:want|like) (?:this|that|it)(?: one)?|(?:yeh|ye) (?:wala )?nahi)$/.test(t)) return { kind: "others" };
  if (/^(?:(?:no|nope|nahi) )?(?:(?:not|i (?:don't|do not) (?:want|like)) (?:this|that|it)(?: one)? )?(?:please )?(?:(?:show|give|suggest)(?: me)? (?:more|(?:some |the )?others)|(?:(?:show|give|suggest)(?: me)? )?(?:some |the |any )?(?:other|more|different) (?:ones|options?|dishes|choices)|(?:kuch aur|dusra|dusre) dikhao)(?: please)?$/.test(t)) return { kind: "others" };

  const past = parseHistory(t);
  if (past) return past;
  const likes = t.match(/^(?:please )?(?:remember|note|yaad rakh(?:na|o)?)(?: that)? i (?:really )?(don't like|do not like|hate|dislike|love|like|prefer)(?: eating)? (.+)$/);
  if (likes) return { kind: "remember", liking: /^(love|like|prefer)$/.test(likes[1]!) ? "like" : "dislike", what: likes[2]! };
  const forget = t.match(/^(?:please )?forget (?:(?:that )?i (?:really )?(?:don't like|do not like|don't eat|hate|dislike|love|like|prefer) (.+)|(?:all )?my (?:saved )?(?:tastes|likes|dislikes|preferences)(?: and dislikes)?)$/);
  if (forget) return { kind: "forget", what: forget[1] };

  const pick = t.match(/^(?:i(?:'ll| will)? (?:take|want|have) |give me |add |order )?(?:the )?(\w+)(?: (?:one|option|wala|wali))?(?: (?:please|chalega|chalegi|dedo|de do|dena|do|kar do))?$/);
  if (pick && Object.hasOwn(ORDINALS, pick[1]!)) return { kind: "pick", index: ORDINALS[pick[1]!]! };
  const option = t.match(/^(?:i(?:'ll| will)? take |add )?(?:option|number|no|#) ?#?(\d{1,2})(?: please)?$/) ?? t.match(/^(\d{1,2})$/);
  if (option) return { kind: "pick", index: Number(option[1]) };

  const more = t.match(new RegExp(`^(?:add )?(${NUMBER}) more(?: of (?:it|them|those|that))?(?: please)?$`)) ?? t.match(/^(ek) aur$/);
  if (more) return { kind: "more", quantity: toNumber(more[1]!) };
  if (/^(double it|make it double)$/.test(t)) return { kind: "quantity", quantity: 2 };
  const quantity =
    t.match(new RegExp(`^(?:please |actually )?(?:make|change) (?:it|that|them|this|the (.+?)|(.+?))(?: to)? (${AMOUNT})(?: plates?| portions?)?(?: please)?$`)) ??
    t.match(new RegExp(`^(?:i(?:'d)? (?:want|need|like) |only |just )?()()(${AMOUNT}) (?:of (?:it|them|those|these)|plates?|portions?|chahiye)(?: please)?$`)) ??
    t.match(new RegExp(`^(?:actually|only|just|sirf|bas) ()()(${AMOUNT})(?: please)?$`)) ??
    t.match(/^(?:(?:isko|ise|inko) )?()()(ek|do|teen|chaa?r|paa?nch|\d+) (?:kar|bana) (?:do|dijiye)$/);
  // "make my budget 500" is a limit, not an amount of food.
  if (quantity && !/\b(?:budget|limit|total)\b/.test(quantity[1] ?? quantity[2] ?? "")) {
    const word = quantity[3]!;
    return { kind: "quantity", quantity: word === "do" ? 2 : toNumber(word), target: quantity[1] || quantity[2] || undefined };
  }

  const by =
    /\b(less spicy|least spicy|milder|mildest|not so spicy|kam teekha)\b|^(?:(?:it's|it is|that's|this is) )?too (?:spicy|hot|teekha)$/.test(t) ? "less_spicy"
    : /\b(spicier|spiciest|more spicy|zyada teekha|aur teekha)\b|^(?:make it |i want it )?(?:extra|very) (?:spicy|teekha)$/.test(t) ? "spicier"
    : /\b(cheaper|cheapest|less expensive|sasta|sasti|too (?:expensive|costly|pricey)|mehnga|mahanga|mehenga)\b/.test(t) ? "cheaper"
    : /\b(faster|quicker|fastest|quickest|too slow|jaldi wala)\b|\btakes? too long$/.test(t) ? "faster" : null;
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
  if (/^(?:mera |wahi )?usual(?: wala)?(?: order)? (?:mangwa do|mangao|kar do|karo|laga do|bhej do|chahiye|de do)$/.test(t)) return { kind: "usual" };
  if (/^(?:(?:repeat|order|reorder) (?:my |the )?last order(?: again)?|(?:(?:i want|get me|give me|order) )?(?:the )?same(?: (?:thing|order|food))? (?:as|like) (?:last time|before|yesterday)|(?:get me |give me )?what i (?:had|ordered) last time|same again|order again|my last order again|(?:wahi )?pichl[ai] (?:baar )?(?:wala|wali)(?: order)?(?: kar do)?|wahi (?:wala|order)(?: kar do)?)(?: please)?$/.test(t)) return { kind: "usual", last: true };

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

/**
 * Removes each phrase it understands and returns what is left, so the rest can be searched for.
 * `badQuantity` means an amount was asked for that nobody can order, such as -5 or 100.
 */
const isAllergen = (word: string) => {
  const found = normaliseAllergens([word]);
  return found.length > 0 && found.every(isKnownAllergen);
};
const ITEM = "(?:tree )?[a-z]+";
/**
 * Commas are dropped later on, so a list of allergens is joined with "and" first:
 * "allergic to milk, eggs and wheat" is three allergies, not one.
 */
function joinAllergens(text: string): string {
  // "no peanuts, fish curry" stays apart: that fish is a dish they want.
  const next = `(?=(${ITEM})\\s*(?:$|[,.!?;/&]|(?:and|or|aur|ya|se|mat|nahi|nahin|nai|bilkul|allergy|allergies|allergic|intolerance|free)\\b))`;
  const pairs = text.replace(new RegExp(`\\b(${ITEM})\\s*[,/&]\\s*(?:(?:and|or|aur|ya)\\s+)?${next}`, "g"), (all, a: string, b: string) => (isAllergen(a) && isAllergen(b) ? `${a} and ` : all));
  // After "allergic to", a food we have no data on also belongs to the list when a known allergen follows it.
  return pairs.replace(new RegExp(`((?:allerg(?:ic|y) (?:to|from)|intolerant to|can(?:'t|not) (?:eat|have))\\s+)(${ITEM}(?:\\s*(?:[,/&]\\s*(?:(?:and|or|aur|ya)\\s+)?|\\b(?:and|or|aur|ya)\\s+)${ITEM})+)`, "g"), (all: string, lead: string, list: string, at: number, whole: string) => {
    const items = list.split(/\s*(?:[,/&]\s*(?:(?:and|or|aur|ya)\s+)?|\b(?:and|or|aur|ya)\s+)/);
    // In "allergic to peanuts, egg biryani please" the egg is part of a dish they want.
    const next = whole.slice(at + all.length).match(/^\s+([a-z]+)/)?.[1];
    const dish = next && !FILLER.has(next) && !/^(?:and|or|aur|ya)$/.test(next);
    const stop = items.findIndex((w, i) => FILLER.has(w) || (dish && i === items.length - 1));
    const last = (stop < 0 ? items : items.slice(0, stop)).findLastIndex(isAllergen);
    if (last < 1) return all;
    const after = items.slice(last + 1).join(", ");
    return lead + items.slice(0, last + 1).join(" and ") + (after && `, ${after}`);
  });
}

export function extractLimits(raw: string): { limits: Limits; quantity?: number; badQuantity?: boolean; rest: string } {
  let t = ` ${joinAllergens(raw.toLowerCase().replace(/[’`]/g, "'")).replace(/,(?=\d{3}\b)/g, "").replace(/[!?.,;:]+(?=\s|$)/g, " ").replace(/\baur\b/g, "and")} `;
  const limits: Limits = {};
  const allergens = new Set<string>();
  const take = (re: RegExp, use: (m: RegExpMatchArray) => boolean | string | void) => {
    t = t.replace(re, (...args) => {
      const m = args.slice(0, args.findIndex((a) => typeof a === "number")) as unknown as RegExpMatchArray;
      const left = use(m);
      return left === false ? m[0]! : typeof left === "string" ? ` ${left} ` : " ";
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
  take(/\b(?:under|below|less than|maximum|max|up ?to|within|not more than|no more than|at most|(?:budget|limit)(?: of| is| to)?|for)\s*(?:₹|rs\.?|inr)\s*(\d{2,6})\b(?:\s*(?:rupees|rs|bucks))?/g, money);
  take(/\b(?:under|below|less than|maximum|max|up ?to|within|not more than|no more than|at most|(?:budget|limit)(?: of| is| to)?)\s*(\d{2,6})\b(?:\s*(?:rupees|rs|bucks))?/g, money);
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
  const listed = (words: string) => words.split(/\s*(?:,|\band\b|\bor\b|&|\/)\s*/).map((w) => w.trim()).filter(Boolean);
  const known = (words: string, keepUnknown: boolean): boolean => {
    const found = normaliseAllergens(listed(words));
    if (!keepUnknown && !found.every(isKnownAllergen)) return false;
    for (const a of found) allergens.add(a);
    return found.length > 0;
  };
  /** "allergic to peanuts and i want a dosa": the list ends where the sentence goes on. */
  const stated = (words: string): boolean | string => {
    const list = listed(words);
    const stop = list.findIndex((w) => FILLER.has(w));
    const mine = stop < 0 ? list : list.slice(0, stop);
    return mine.length > 0 && known(mine.join(" and "), true) && (stop < 0 ? "" : list.slice(stop).join(" and "));
  };
  /** "no peanuts and dosa": the allergens count, and the other words stay for the search. */
  const avoided = (lead: string, words: string): boolean | string => {
    const list = listed(words);
    const other = list.filter((w) => !known(w, false));
    if (other.length === list.length) return false;
    return other.length && !isAllergen(list[0]!) ? `${lead} ${other.join(" and ")}` : other.join(" and ");
  };
  /** "peanut and dairy allergy": the last word is always meant, and the known ones before it. */
  const before = (words: string): boolean | string => {
    const list = listed(words);
    const last = list.pop()!;
    return !FILLER.has(last) && known(last, true) && list.filter((w) => !known(w, false)).join(" and ");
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
  take(/\b(?:i(?:'m| am| have)?(?: an?)? )?(?:allerg(?:ic|y) (?:to|from)|can(?:'t|not) (?:eat|have)|intolerant to)\s+((?:tree )?[a-z]+(?:(?: and | or |, ?| & )(?:tree )?[a-z]+)*)/g, (m) => stated(m[1]!));
  take(/\b(?:my |food )*allergies\s+(are |include )?((?:tree )?[a-z]+(?:(?: and | or | & )(?:tree )?[a-z]+)*)/g, (m) => (m[1] || isAllergen(listed(m[2]!)[0]!)) && stated(m[2]!));
  take(/\b(?:i )?(?:don't|do not|never) (?:eat|have)\s+((?:tree )?[a-z]+(?:(?: and | or | & )(?:tree )?[a-z]+)*)/g, (m) => avoided("no", m[1]!));
  take(/\b((?:tree )?[a-z]+(?: (?:and|or) (?:tree )?[a-z]+)*)[ -](?:allergy|allergies|intolerance|intolerant)\b/g, (m) => before(m[1]!));
  take(/\b((?:tree )?[a-z]+(?: (?:and|or) (?:tree )?[a-z]+)*)[ -]free\b/g, (m) => isAllergen(m[1]!.split(" ").at(-1)!) && before(m[1]!));
  take(/\b(no|without|avoid|bina)\s+((?:tree )?[a-z]+(?:(?: and | or | & )(?:tree )?[a-z]+)*)/g, (m) => avoided(m[1]!, m[2]!));

  take(/\b(?:i(?:'m| am) )?(?:a )?(?:pure )?vegan\b/g, () => {
    limits.vegOnly = true;
    for (const a of ["dairy", "egg"]) allergens.add(a);
  });
  take(/\b(?:i(?:'m| am) )?(?:a )?jain(?: food)?\b/g, () => void (limits.jain = true));
  take(/\b(?:i(?:'m| am) )(?:a )?(?:pure )?(?:veg|vegetarian)\b|\b(?:pure |a )?vegetarian\b/g, () => void (limits.vegOnly = true));
  if (allergens.size) limits.excludeAllergens = [...allergens].sort();

  let quantity: number | undefined;
  let badQuantity = false as boolean;
  const count = (n: number) => {
    if (!Number.isInteger(n) || n < 1 || n > MAX_QUANTITY) return false;
    quantity ??= n;
  };
  const refuse = () => void (badQuantity = true);
  take(/(?<=\s)-\d+\b/g, refuse);
  // Only where it can be an amount: "chicken 65" is a dish.
  take(/^ (?:(?:please|order|get|give|add|send|i|want|need|me) )*(?:0|\d{3,}|5[1-9]|[6-9]\d) (?=[a-z]{3,})(?!min|hour|hr|rs\b|rupee|people|person)/g, refuse);
  take(/\bfor (?:0|\d{3,}|5[1-9]|[6-9]\d) (?:people|persons?|of us|friends|guests)\b/g, refuse);
  // "do" is two at the start of a Hinglish order ("do biryani"), "give" at the end of one, and neither in "do you have".
  take(/^ (?:mujhe |humein |bhai )?do (?!you\b|the\b|they\b|not\b|any\b|that\b|this\b|have\b|some\b|your\b|people\b|anything\b|something\b)(?=[a-z]{3,})/g, () => count(2));
  take(new RegExp(`\\bfor (${NUMBER})(?: people| persons?| of us| friends)?\\b`, "g"), (m) => count(toNumber(m[1]!)));
  take(new RegExp(`\\b(${NUMBER})\\s*(?:x|plates? of|portions? of|orders? of)?\\s+(?=${FOOD_WORD})`, "g"), (m) => (/house|junction|hub|corner/.test(t.slice(Math.max(0, t.indexOf(m[0]!) - 12), t.indexOf(m[0]!))) ? false : count(toNumber(m[1]!))));

  return { limits, quantity, ...(badQuantity && { badQuantity }), rest: t.replace(/\s+/g, " ").trim() };
}

const CUISINES: [RegExp, string][] = [
  [/\bsouth indian\b/, "South Indian"], [/\bnorth indian\b/, "North Indian"], [/\b(?:indo[ -])?chinese\b/, "Chinese"],
  [/\bstreet food\b/, "Street Food"], [/\bsea ?food\b/, "Seafood"], [/\bhealthy\b/, "Healthy"],
];

/** Words that say when, who or how to order, but not what. */
const FILLER = new Set(
  "i'd i'll i've sure hi hello hey namaste mood help each one plate plates plet khani khaani hona bajat does cost costs price prices wanna having order add get give me us i i'm im am want need would like love have some something anything someone nice good tasty yummy great food khana khaana meal lunch dinner supper tonight today now please pls can could you your we my our for the a an of to from in at on and or with that this it is are be do kuch chahiye mujhe mangwa mangao dikhao bhai yaar ka ki ke hai office home party friends family people persons everyone hungry feel feeling craving quick quickly fast urgent asap whatever they recommend recommended best top popular show find suggest suggestion recommend search looking look options option what which any available really very just also actually maybe let's lets try place whole total order's deliver delivered delivery arrives than less more around about near nearby by kar karo do dijiye dedo mangwa mangao khilao mein tak wala wali sa si se hi bhi to toh na please abhi zara thoda bhook bhookh lagi khila khilaiye order remember note rakhna rakho ok okay then too hmm accha acha phir instead change make budget limit".split(" "),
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

/** "gulab jamun and 2 masala dosa" as separate dishes. Null when it is one request. */
export function splitDishes(raw: string): { subject: string; quantity: number }[] | null {
  const whole = new Set(parseFoodRequest(extractLimits(raw).rest).subject.split(" "));
  const parts = raw
    .toLowerCase()
    .split(/\s*(?:,(?!\d)|\+|&|\band\b|\baur\b|\bplus\b)\s*/)
    .map((part) => {
      const { rest, quantity = 1 } = extractLimits(part);
      return { subject: parseFoodRequest(rest).subject, quantity };
    })
    // Words the whole message did not count as food, such as "dairy" in "no peanuts and dairy", are not dishes.
    .filter((p) => p.subject && p.subject.split(" ").every((w) => whole.has(w)))
    .slice(0, 4);
  return parts.length > 1 && !whole.has("without") ? parts : null;
}

const MENU_WORDS = new Set("menu menus card restaurant restaurants outlet outlets see full complete entire all have has does wanna open available list there them their serve sell items item dishes everything today what's whats who whose go check from".split(" "));
/** What is left of a message about restaurants once the words about menus are gone. Empty means they want the menu itself. */
export const foodBesideMenu = (subject: string) => subject.split(" ").filter((w) => w && !MENU_WORDS.has(w)).join(" ");
/** "i wanna see the full menu", "which restaurants are open", "what all do you have". */
export const asksForMenus = (text: string) => /\b(?:menus?|restaurants?|outlets?)\b|^what (?:all )?(?:do )?you (?:have|serve|sell)\b/.test(tidy(text));
