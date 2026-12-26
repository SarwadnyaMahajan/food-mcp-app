import { randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { conversations, feedback, messages, orderItems, orders, tickets } from "@/db/schema";
import { maskPii } from "@/privacy/mask";
import { DomainError } from "./errors";
import { trackOrder } from "./orders";
import { whenLabel } from "./schedule";
import type { Caller } from "./tokens";

/** Problems with an order, and stars for it. Words people write are stored for the care team only: no tool ever reads them out again. */

/** Someone can answer only when the operator has set a key for the care desk. */
export const careDeskOpen = () => (process.env.CARE_DESK_KEY ?? "").length >= 24;

export const TOPICS = { missing_item: "a missing dish", wrong_item: "a wrong dish", late: "a late order", quality: "bad food", allergy: "an allergy problem", payment: "the payment", other: "another problem" } as const;
export type Topic = keyof typeof TOPICS;
export const TOPIC_IDS = Object.keys(TOPICS) as [Topic, ...Topic[]];
export const MOST_WORDS = 500;
const MOST_TICKETS = 20;

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newId = () => `HELP-${Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`;
const clean = (words = "") => maskPii(words.replace(/\s+/g, " ").trim().slice(0, MOST_WORDS)).text;
const minutes = (from: string, to: string | Date) => Math.max(1, Math.round((new Date(to).getTime() - Date.parse(from)) / 60_000));

/** Only what the order itself can prove. A person would still have to look at the rest. */
function checkClaim(topic: Topic, order: Awaited<ReturnType<typeof trackOrder>>, now: Date): void {
  if (topic === "allergy" || topic === "payment" || topic === "other") return;
  if (order.status === "CANCELLED") throw new DomainError("NOTHING_TO_FIX", "That order was cancelled, so there is nothing to fix.");
  const arrived = order.history.find((h) => h.status === "DELIVERED")?.at;
  if (topic === "late" && order.deliver_at) {
    if (new Date(arrived ?? now).getTime() > Date.parse(order.deliver_at) + 60_000) return;
    throw new DomainError("NOTHING_TO_FIX", arrived ? "Your order arrived by the time you chose." : `Your order is not late yet. It should arrive ${whenLabel(order.deliver_at, now)}.`);
  }
  if (topic === "late") {
    const passed = minutes(order.placed_at, arrived ?? now);
    if (passed > order.eta_minutes) return;
    throw new DomainError("NOTHING_TO_FIX", arrived ? `Your order arrived after ${passed} min, and we said about ${order.eta_minutes}.` : `Your order is not late yet. We said about ${order.eta_minutes} minutes, and ${passed} min passed.`);
  }
  if (!arrived) throw new DomainError("NOTHING_TO_FIX", "Your order has not arrived yet. Tell me once you have it.");
}

export async function openTicket(db: Db, caller: Caller, input: { topic: Topic; message?: string; orderId?: string }, now = new Date()) {
  const order = await trackOrder(db, caller, input.orderId, now).catch((err: unknown) => {
    // Someone without an order can still ask for help. A wrong order id is an error.
    if (err instanceof DomainError && err.code === "NOT_FOUND" && !input.orderId && ["payment", "other"].includes(input.topic)) return null;
    throw err;
  });
  if (order) checkClaim(input.topic, order, now);
  const words = clean(input.message);
  const [row] = await db.transaction(async (tx) => {
    const [known] = order ? await tx.select().from(tickets).where(and(eq(tickets.orderId, order.order_id), eq(tickets.topic, input.topic))).for("update") : [];
    if (!known && (await tx.$count(tickets, and(eq(tickets.userId, caller.userId), eq(tickets.status, "open")))) >= MOST_TICKETS) throw new DomainError("RATE_LIMITED", "You have many open help tickets already. Please wait until they are answered.");
    // One ticket per problem. Saying it again adds the new words and opens it again, also when two requests arrive at once.
    return tx.insert(tickets).values({ id: newId(), userId: caller.userId, orderId: order?.order_id ?? null, topic: input.topic, message: words, conversationId: caller.chatId ?? null })
      .onConflictDoUpdate({ target: [tickets.orderId, tickets.topic], set: { message: sql`left(trim(${tickets.message} || ' ' || ${words}), 2000)`, status: "open", ...(caller.chatId && { conversationId: caller.chatId }) } })
      .returning({ id: tickets.id, status: tickets.status, createdAt: tickets.createdAt, isNew: sql<boolean>`(xmax = 0)` });
  });
  return {
    ticket_id: row!.id, topic: input.topic, status: row!.status, already_open: !row!.isNew, created_at: row!.createdAt.toISOString(),
    order_id: order?.order_id ?? null, restaurant: order?.restaurant.name ?? null,
    advice: input.topic === "allergy" ? "Please do not eat any more of it. If anyone feels unwell, call 112 now." : input.topic === "payment" ? "No money moves in this demo, so nothing was charged and there is nothing to pay back." : "",
    note: careDeskOpen() ? "If our care team answers, you will see it in this chat." : "This is a demo, so no person will answer it.",
  };
}

export async function listTickets(db: Db, userId: string) {
  return db.select({ id: tickets.id, topic: tickets.topic, status: tickets.status, orderId: tickets.orderId, message: tickets.message, reply: tickets.reply, at: tickets.createdAt }).from(tickets).where(eq(tickets.userId, userId)).orderBy(desc(tickets.createdAt)).limit(MOST_TICKETS);
}

/** True while someone in this chat waits for the care team. */
export const waitsForCare = async (db: Db, chatId: string): Promise<boolean> => careDeskOpen() && (await db.$count(tickets, and(eq(tickets.conversationId, chatId), eq(tickets.status, "open")))) > 0;

/** What the care team sees: the problem and the order. Never a name, an address, a phone number or a diet. */
export async function deskTickets(db: Db) {
  const rows = await db
    .select({ id: tickets.id, topic: tickets.topic, status: tickets.status, message: tickets.message, reply: tickets.reply, at: tickets.createdAt, orderId: tickets.orderId, restaurant: orders.restaurantName, total: orders.total, placedAt: orders.placedAt })
    .from(tickets).leftJoin(orders, eq(orders.id, tickets.orderId))
    // Allergy problems cannot wait. After that, whoever has waited longest.
    .orderBy(desc(sql`${tickets.status} = 'open'`), desc(sql`${tickets.topic} = 'allergy'`), asc(tickets.createdAt)).limit(100);
  const ids = rows.flatMap((r) => r.orderId ?? []);
  const items = ids.length ? await db.select({ orderId: orderItems.orderId, name: orderItems.name, quantity: orderItems.quantity }).from(orderItems).where(inArray(orderItems.orderId, ids)) : [];
  return rows.map((r) => ({ ...r, items: items.filter((i) => i.orderId === r.orderId).map((i) => `${i.quantity} × ${i.name}`) }));
}
export type DeskTicket = Awaited<ReturnType<typeof deskTickets>>[number];

/** Saves the answer and puts it in the customer's chat as a message from a person. Closes the ticket. */
export async function answerTicket(db: Db, id: string, reply: string, now = new Date()): Promise<void> {
  const text = clean(reply);
  if (!text) throw new DomainError("INVALID_INPUT", "Write an answer first.");
  await db.transaction(async (tx) => {
    const [ticket] = await tx.select().from(tickets).where(eq(tickets.id, id)).for("update");
    if (!ticket) throw new DomainError("NOT_FOUND", "That ticket does not exist.");
    // A ticket from an outside assistant, or from a deleted chat, is answered in the customer's newest chat.
    const [newest] = ticket.conversationId ? [] : await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.userId, ticket.userId)).orderBy(desc(conversations.lastActiveAt)).limit(1);
    const chat = ticket.conversationId ?? newest?.id;
    await tx.update(tickets).set({ reply: text, repliedAt: now, status: "closed" }).where(eq(tickets.id, id));
    if (chat) await tx.insert(messages).values({ conversationId: chat, role: "care", text });
  });
}

/** Stars, words or both. Only for food that arrived. Rating again replaces the stars. */
export async function rateOrder(db: Db, caller: Caller, input: { stars?: number; comment?: string; orderId?: string }, now = new Date()) {
  const comment = clean(input.comment);
  if (input.stars === undefined && !comment) throw new DomainError("INVALID_INPUT", "Give 1 to 5 stars, a comment, or both.");
  const order = await trackOrder(db, caller, input.orderId, now);
  if (order.status !== "DELIVERED") throw new DomainError("NOTHING_TO_FIX", order.status === "CANCELLED" ? "That order was cancelled, so there is nothing to rate." : "You can rate your order once it has arrived.");
  await db.insert(feedback).values({ orderId: order.order_id, userId: caller.userId, stars: input.stars ?? null, comment })
    .onConflictDoUpdate({ target: feedback.orderId, set: { ...(input.stars !== undefined && { stars: input.stars }), ...(comment && { comment }), updatedAt: now } });
  return trackOrder(db, caller, order.order_id, now);
}
