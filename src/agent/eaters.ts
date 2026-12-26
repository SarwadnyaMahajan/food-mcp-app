import { tidy } from "./parse";

/** "A dosa for Mom", read in code. Only names the person saved count, so nothing here can be made up. */

export type Eaters = { names: string[]; /** The message without the words about who it is for. */ rest: string };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
/** What is left when the message only said who it is for. */
export const ONLY_WHO = /^(?:(?:please|this|that|it|it's|its|is|order|the|my|food|now|something|one|yeh|ye|hai|khana|make|change|genie)\s*)*$/;

export function readEaters(raw: string, saved: readonly string[]): Eaters | null {
  const said = raw.trim();
  if (/^(?:(?:this|it|the order|order)(?: is|'s)? )?(?:just|only) for (?:me|myself)$|^for me only$|^(?:yeh )?(?:sirf|bas) mere liye(?: hai)?$/.test(tidy(said))) return { names: [], rest: "" };
  // The words belong to the kitchen or to the care team.
  if (!saved.length || /^(?:please )?(?:note|tell|ask|chef|help|feedback|complaint|problem|remember|forget)\b/i.test(said) || /\ballerg|\b(?:did|ordered)\b/i.test(said)) return null;
  const name = `(?:${[...saved].sort((a, b) => b.length - a.length).map(escape).join("|")})`;
  const own = "(?:my |our |meri |mere )?";
  const several = `${own}${name}(?:(?:\\s*,\\s*|\\s+(?:and|aur|&)\\s+)${own}${name})*`;
  const forms = [new RegExp(`(?<![\\p{L}\\p{N}])(?:for|with) (?:me(?:,| and| aur) )?(${several})(?: too| also)?(?![\\p{L}\\p{N}'’])`, "iu"), new RegExp(`(?<![\\p{L}\\p{N}])(?:mere aur )?(${several}) ke liye(?: bhi)?(?![\\p{L}\\p{N}])`, "iu")];
  for (const re of forms) {
    const m = said.match(re);
    if (!m) continue;
    const words = m[1]!.toLowerCase().replace(/\s+/g, " ");
    return { names: saved.filter((s) => new RegExp(`(?<![\\p{L}])${escape(s.toLowerCase())}(?![\\p{L}])`, "u").test(words)), rest: said.replace(m[0], " ").replace(/\s+/g, " ").trim() };
  }
  return null;
}

const KIN = "mom|mum|mummy|maa|mother|dad|papa|father|wife|husband|son|daughter|brother|sister|beta|beti|behen|grandmother|grandma|grandfather|grandpa|dadi|nani|dada|nana|baby|kid|child";
/** "My mom is allergic to peanuts": whose card it belongs on. Friends and guests are not family, so theirs stays in this chat. */
export function kinWithAllergy(raw: string, saved: readonly string[]): string | null {
  const t = tidy(raw);
  if (!/\ballerg/.test(t) || /\bnot allergic\b/.test(t)) return null;
  const known = saved.find((s) => new RegExp(`^(?:please |remember |save |that |my |our |meri |mere |mera )*${escape(s.toLowerCase())} (?:is|has|ko|ka|ki)\\b`, "u").test(t));
  const kin = known ?? t.match(new RegExp(`^(?:please |remember |save |that )*(?:my |our |meri |mere |mera )(${KIN}) (?:is|has|ko|ka|ki)\\b`))?.[1];
  return kin ? kin.charAt(0).toUpperCase() + kin.slice(1) : null;
}
