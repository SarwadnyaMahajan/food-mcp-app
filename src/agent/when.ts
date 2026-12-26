import { fromIndian, indian } from "@/core/schedule";

/** Reads "at 8 pm", "tomorrow at 1:30" and "raat 8 baje" in code. The bill always says the time back before anyone agrees to it. */

export type When = { at: Date; /** The message without the time. */ rest: string };

const HOURS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12 };
const HOUR = `(\\d{1,2}|${Object.keys(HOURS).join("|")})`;
const DAY = "(today|tonight|tomorrow|aaj|kal)";
const PART = "(subah|dopahar|dopeher|shaam|sham|raat|(?:in the )?morning|(?:in the )?afternoon|(?:in the )?evening|at night|night)";
const LEAD = "(?:(?:at|by|for|around|about)\\s+)?";
/** Groups: day, part, hour, minutes, am or pm, part, day. */
const FORMS = [
  new RegExp(`(?<![\\w₹])(?:${DAY}\\s+)?(?:${PART}\\s+)?${LEAD}(\\d{1,2})(?:[:.](\\d{2}))?\\s*([ap])\\.?m\\b\\.?(?:\\s+${PART})?(?:\\s+${DAY}\\b)?`, "i"),
  new RegExp(`(?<![\\w₹])(?:${DAY}\\s+)?(?:${PART}\\s+(?:ko\\s+|ke\\s+|mein\\s+)?)?${LEAD}${HOUR}(?:[:.](\\d{2}))?\\s*(?:baje|bajey|o'?clock)()(?:\\s+(?:tak|ko|ke liye|pe|par)\\b)?(?:\\s+${PART})?(?:\\s+${DAY}\\b)?`, "i"),
  new RegExp(`(?<![\\w₹])(?:${DAY}\\s+)?(?:${PART}\\s+)?(?:at|by|for|around|about)\\s+(\\d{1,2})[:.](\\d{2})\\b()(?:\\s+${PART})?(?:\\s+${DAY}\\b)?`, "i"),
  // A bare number is a time only after "at", with nothing behind it that could make it an amount.
  new RegExp(`(?<![\\w₹])(?:${DAY}\\s+)?()at\\s+(\\d{1,2})()()(?:\\s+${PART})?(?:\\s+${DAY})?(?=\\s*(?:please\\s*)?[.!?]*$)`, "i"),
];

export function readTime(said: string, now = new Date()): When | null {
  // Questions about the past, about opening hours and about menus are not plans.
  if (/\b(?:did|was|were|had|ordered|came|arrived|yesterday|open|opens|close|closes|closed|khula|band)\b/i.test(said)) return null;
  for (const re of FORMS) {
    const m = said.match(re);
    if (!m) continue;
    const [whole, day1, part1, hourText, minuteText, half, part2, day2] = m;
    const hour = HOURS[hourText!.toLowerCase()] ?? Number(hourText);
    const minute = Number(minuteText ?? 0);
    if (hour > 23 || minute > 59 || (half && (hour < 1 || hour > 12))) continue;
    const day = (day1 ?? day2 ?? "").toLowerCase();
    const part = `${part1 ?? part2 ?? ""} ${day === "tonight" ? "night" : ""}`.toLowerCase();
    const today = indian(now).day;
    const first = day === "tomorrow" || day === "kal" ? today + 1 : today;

    let hours: number[];
    let nextDay = 0;
    if (half) hours = [(hour % 12) + (half.toLowerCase() === "p" ? 12 : 0)];
    else if (hour > 12 || hour === 0) hours = [hour];
    else if (/subah|morning/.test(part)) hours = [hour % 12];
    else if (/dop|afternoon|sha?a?m|evening/.test(part)) hours = [(hour % 12) + 12];
    else if (/raat|night/.test(part)) {
      // "Raat 1 baje" is after midnight.
      hours = [hour === 12 || hour < 5 ? hour % 12 : hour + 12];
      nextDay = hour === 12 || hour < 5 ? 1 : 0;
    } else hours = [hour % 12, (hour % 12) + 12].filter((h) => h >= 10);
    if (!hours.length) hours = [(hour % 12) + 12];
    const on = (d: number) => hours.map((h) => fromIndian(d + nextDay, h * 60 + minute));
    // Without a day it is the next time the clock shows it.
    const at = on(first).find((t) => t > now) ?? (day ? on(first).at(-1)! : on(first + 1)[0]!);
    return { at, rest: said.replace(whole, " ").replace(/\s+/g, " ").trim().replace(/[\s,]+(?:(?:but|and|aur|lekin|par)\s*)?$/i, "") };
  }
  return null;
}

const PLAN_WORDS = new Set("please pls can could you i want need to it this that the my me us for send deliver schedule plan bring order food delivery arrive arrives come reach be here ready place keep set time change make later on at by yes ok okay haan ji kar karo do dena bhej bhejo bhejna mangwa chahiye mujhe isko ise yeh ye khana ko ke liye hai tak pe par a an is it's and genie will should delivered sent deliver it".split(" "));
/** True when nothing but the wish for a time was said. "Yes, at 8 pm" is here too: the bill changes, so it must be shown again. */
export const onlyTime = (rest: string) => rest.toLowerCase().split(/[^\p{L}']+/u).filter(Boolean).every((w) => PLAN_WORDS.has(w));
