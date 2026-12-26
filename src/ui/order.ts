import type { Order } from "@/agent/genie";

export const STATUSES = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Preparing"], ["OUT_FOR_DELIVERY", "Out for delivery"], ["DELIVERED", "Delivered"]] as const;
export const statusLabel = (status: Order["status"]) => STATUSES.find(([id]) => id === status)?.[1] ?? "Cancelled";
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
