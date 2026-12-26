import { DomainError } from "./errors";

/** Delivery at a chosen time. Every time people read or say here is Indian time. */

const IST = 5.5 * 3_600_000;
const MINUTE = 60_000;
export const MOST_DAYS_AHEAD = 2;

/** The calendar and clock in India, whatever zone the server runs in. */
export function indian(at: Date) {
  const d = new Date(at.getTime() + IST);
  return { day: Math.floor(d.getTime() / 86_400_000), date: d.getUTCDate(), month: d.getUTCMonth(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
/** The moment when it is this many minutes past midnight in India, on that day number. */
export const fromIndian = (day: number, minutes: number) => new Date(day * 86_400_000 + minutes * MINUTE - IST);

const clock = (minutes: number) => `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${minutes % 1440 < 720 ? "am" : "pm"}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "today at 8:00 pm". */
export function whenLabel(at: Date | string, now = new Date()): string {
  const t = indian(new Date(at));
  const days = t.day - indian(now).day;
  return `${days === 0 ? "today" : days === 1 ? "tomorrow" : `${t.date} ${MONTHS[t.month]}`} at ${clock(t.minutes)}`;
}

/** Why food cannot arrive at this time, in words for the person. Null when it can. */
export function timeProblem(at: Date, now: Date, place?: { name: string; openHours: string; etaMinutes: number }): string | null {
  if (at.getTime() > now.getTime() + MOST_DAYS_AHEAD * 86_400_000) return `I can plan an order up to ${MOST_DAYS_AHEAD} days ahead.`;
  if (at <= now) return `The time you gave, ${whenLabel(at, now)}, has passed.`;
  if (!place) return null;
  const open = place.openHours.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/)?.slice(1).map(Number);
  if (open) {
    const [from, to] = [open[0]! * 60 + open[1]!, open[2]! * 60 + open[3]!];
    const { minutes } = indian(at);
    // Some kitchens close after midnight.
    if (!(from <= to ? minutes >= from && minutes <= to : minutes >= from || minutes <= to)) return `${place.name} is closed then. It is open from ${clock(from)} to ${clock(to)}.`;
  }
  if (at.getTime() < now.getTime() + place.etaMinutes * MINUTE) return `That is too soon. The food needs about ${place.etaMinutes} minutes.`;
  return null;
}

/** Reads the time an assistant sends. An empty text means as soon as possible. */
export function parseWhen(text: string | undefined): Date | null | undefined {
  if (text === undefined || !text) return text === undefined ? undefined : null;
  const at = new Date(text);
  if (Number.isNaN(at.getTime())) throw new DomainError("INVALID_INPUT", "deliver_at must be a date and time with a time zone.");
  return at;
}
