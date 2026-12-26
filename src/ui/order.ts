import type { Order } from "@/agent/genie";
import { SIMULATOR_SECONDS } from "@/core/constants";
import { whenLabel } from "@/core/schedule";

export const STATUSES = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Preparing"], ["OUT_FOR_DELIVERY", "Out for delivery"], ["DELIVERED", "Delivered"]] as const;
export const statusLabel = (status: Order["status"]) => STATUSES.find(([id]) => id === status)?.[1] ?? "Cancelled";
/** Placed for a later time, and the kitchen has not started. */
export const planned = (o: Order) => o.status === "PLACED" && !!o.deliver_at;
export const orderLabel = (o: Order) => (planned(o) ? `Planned for ${whenLabel(o.deliver_at!)}` : statusLabel(o.status));
/** When a planned order starts to have news. */
export const newsFrom = (o: Order) => (planned(o) ? Date.parse(o.deliver_at!) - SIMULATOR_SECONDS.DELIVERED * 1_000 : 0);
/** "for you and Mom". */
export const eaters = (names: readonly string[]) => (names.length ? `Checked for you, ${names.join(", ")}`.replace(/, ([^,]+)$/, " and $1") : "");
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
