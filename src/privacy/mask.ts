/**
 * Hides personal details a user types, before the text reaches an LLM, a log or the database.
 * Patterns cannot catch everything: a person's name or a loosely written address can still get through.
 */

export type MaskCounts = Partial<Record<"PHONE" | "EMAIL" | "UPI" | "ADDRESS", number>>;
export type Masked = {
  text: string;
  /** Placeholder to original. Lives only as long as the request. */
  originals: Map<string, string>;
  /** Next numbers to use, so two phones in one chat never share a label. */
  counts: MaskCounts;
};

const digits = (s: string) => s.replace(/\D/g, "");

function luhn(s: string): boolean {
  const d = digits(s);
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

const D = ["0123456789", "1234067895", "2340178956", "3401289567", "4012395678", "5987604321", "6598710432", "7659821043", "8765932104", "9876543210"];
const P = ["0123456789", "1576283094", "5803796142", "8916043527", "9453126870", "4286573901", "2793806415", "7046913258"];
/** The Verhoeff checksum used by Aadhaar numbers. */
export function verhoeff(s: string): boolean {
  const d = digits(s);
  let c = 0;
  for (let i = 0; i < d.length; i++) c = Number(D[c]![Number(P[i % 8]![Number(d[d.length - 1 - i])])]);
  return c === 0;
}

const ADDRESS_WORDS = /\b(pin|pincode|zip|address|flat|apartment|road|street|lane|nagar|layout|colony|sector|near|opposite|landmark|deliver)\b/i;

export function maskPii(input: string, startCounts: MaskCounts = {}): Masked {
  // Fold look-alike digits and drop invisible characters, so neither can hide a number.
  let text = input
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD\u{E0000}-\u{E007F}]/gu, "")
    .replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x0966));
  const originals = new Map<string, string>();
  const counts: MaskCounts = { ...startCounts };

  // Text that already looks like a placeholder must not be restored as someone's data.
  text = text.replace(/\[(PHONE|EMAIL|UPI|ADDRESS)_\d+\]/g, "($1)");

  const numbered = (kind: keyof MaskCounts) => (match: string) => {
    for (const [label, original] of originals) if (original === match && label.startsWith(`[${kind}_`)) return label;
    counts[kind] = (counts[kind] ?? 0) + 1;
    const label = `[${kind}_${counts[kind]}]`;
    originals.set(label, match);
    return label;
  };

  text = text.replace(/[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi, numbered("EMAIL"));
  text = text.replace(/[\w.-]{2,}@[a-z]{2,}\b/gi, numbered("UPI"));
  text = text.replace(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, (m) => (luhn(m) ? "[CARD]" : m));
  text = text.replace(/(?<!\d)[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?!\d)/g, (m) => (verhoeff(m) ? "[AADHAAR]" : m));
  text = text.replace(/\b[a-z]{5}\d{4}[a-z]\b/gi, "[PAN]");
  text = text.replace(/(?<![\d₹])(?:\+?91[ -]*|0)?[6-9](?:[ -]?\d){9}(?!\d)/g, numbered("PHONE"));

  const address = numbered("ADDRESS");
  text = text.replace(/\b(?:(?:flat|plot|apartment|apt)\s*(?:no\.?|number|#)?|(?:house|door|h\.?)\s*(?:no\.?|number|#))\s*[a-z]?-?\d+[a-z]?(?:\s*,\s*[^,.;!?\n[]{2,40}){0,3}/gi, address);
  text = text.replace(/\b\d+[a-z]?,?\s+(?:[a-z]+\s+){1,3}(?:street(?!\s+food)|road|lane|marg|nagar|colony|layout|avenue)\b/gi, address);
  if (ADDRESS_WORDS.test(input)) text = text.replace(/(?<![\d₹])[1-9]\d{2} ?\d{3}(?!\d)/g, address);

  return { text, originals, counts };
}

/** Puts the user's own details back into a reply shown to that same user. */
export const restorePii = (text: string, originals: ReadonlyMap<string, string>): string =>
  text.replace(/\[(?:PHONE|EMAIL|UPI|ADDRESS)_\d+\]/g, (label) => originals.get(label) ?? label);
