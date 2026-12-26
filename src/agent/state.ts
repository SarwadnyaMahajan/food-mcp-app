import type { Usual } from "@/core/history";
import type { MaskCounts } from "@/privacy/mask";
import type { Lang } from "./language";

/** Limits the user stated in this chat. Code applies them to every search, so the model does not have to remember. */
export type Limits = {
  maxTotal?: number;
  maxEta?: number;
  minSpice?: number;
  maxSpice?: number;
  vegOnly?: boolean;
  jain?: boolean;
  excludeAllergens?: string[];
};

export type ShownDish = {
  id: string;
  name: string;
  price: number;
  spice: number;
  eta: number;
  rating: number;
  jain: boolean;
  restaurantId: string;
  restaurant: string;
};

export type Wanted = { dish: ShownDish; quantity: number };

/** The one thing a "yes" would agree to right now. */
export type Pending =
  | { kind: "confirm"; confirmationId: string; total: number; second: boolean }
  | { kind: "replace_cart"; dish: ShownDish; quantity: number; also?: Wanted[] }
  | { kind: "repeat"; past: Usual; last: boolean; change?: string }
  /** Genie asked what the kitchen should know, so the next message is the note. */
  | { kind: "note" }
  /** The chosen address is in another city, where this cart's restaurant does not deliver. */
  | { kind: "move"; label: string; city: string }
  /** The cart costs more than the limit, and Genie asked for a new one. A "yes" agrees to nothing here. */
  | { kind: "over_limit" }
  /**
   * `suggested` is set when Genie named one dish, so a plain "yes" can mean that one.
   * `replaces` is the dish in the cart they turned down, which the chosen one takes the place of.
   */
  | { kind: "pick"; quantity: number; suggested?: string; replaces?: string };

export type ChatState = {
  limits: Limits;
  shown: ShownDish[];
  /** Matches that did not fit on the screen, for "show me more". */
  more?: ShownDish[];
  /** The dish "it" refers to. */
  focus?: string;
  pending?: Pending;
  /** The language of the person's last clear message. Empty means English. */
  lang?: Lang;
  /** Asked once per order where it should go, and told once that a note is possible. */
  addressAsked?: boolean;
  noteOffered?: boolean;
  /** The arrival time they asked for before there was a bill to put it on. */
  sendAt?: string;
  maskCounts: MaskCounts;
};

export const newState = (): ChatState => ({ limits: {}, shown: [], maskCounts: {} });

/** A new message can tighten allergies but never loosen them. Other limits take the newest value. */
export function mergeLimits(old: Limits, next: Limits): Limits {
  const excludeAllergens = [...new Set([...(old.excludeAllergens ?? []), ...(next.excludeAllergens ?? [])])];
  const merged: Limits = { ...old, ...next, ...(excludeAllergens.length ? { excludeAllergens } : {}) };
  if (next.minSpice !== undefined && next.maxSpice === undefined) delete merged.maxSpice;
  if (next.maxSpice !== undefined && next.minSpice === undefined) delete merged.minSpice;
  if (old.jain) merged.jain = true;
  return merged;
}
