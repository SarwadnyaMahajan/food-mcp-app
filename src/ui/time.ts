const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });
const longDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric" });
const shortDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });

export const clockTime = (at: string | number) => clock.format(new Date(at));

/** Whole calendar days between a moment and today, in the reader's own time zone. */
function daysAgo(at: string | number): number {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((midnight(new Date()) - midnight(new Date(at))) / 86_400_000);
}

export const dayLabel = (at: string | number) => ["Today", "Yesterday"][daysAgo(at)] ?? longDay.format(new Date(at));
export const shortWhen = (at: string | number) => [clockTime(at), "Yesterday"][daysAgo(at)] ?? shortDay.format(new Date(at));
