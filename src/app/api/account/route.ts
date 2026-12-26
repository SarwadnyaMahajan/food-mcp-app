import { asc, eq, inArray } from "drizzle-orm";
import { listAddresses } from "@/core/addresses";
import { DomainError } from "@/core/errors";
import { pastOrders } from "@/core/history";
import { listPeople } from "@/core/people";
import { listTickets } from "@/core/support";
import { listTastes } from "@/core/tastes";
import { getDb } from "@/db/client";
import { conversations, feedback, messages, users } from "@/db/schema";
import { readJson, respond } from "@/server/http";
import { loadProfile, requireUser } from "@/server/session";

export const dynamic = "force-dynamic";

/** Everything we hold about the signed-in person, as one file. */
export const GET = (req: Request) =>
  respond(async () => {
    const user = await requireUser(req);
    const db = await getDb();
    const chats = db.select({ id: conversations.id }).from(conversations).where(eq(conversations.userId, user.id));
    const [profile, addresses, family, tastes, past, tickets, ratings, said] = await Promise.all([
      loadProfile(user.id), listAddresses(db, user.id), listPeople(db, user.id), listTastes(db, user.id), pastOrders(db, user.id), listTickets(db, user.id),
      db.select({ order: feedback.orderId, stars: feedback.stars, comment: feedback.comment }).from(feedback).where(eq(feedback.userId, user.id)),
      db.select({ chat: messages.conversationId, role: messages.role, text: messages.text, at: messages.createdAt }).from(messages).where(inArray(messages.conversationId, chats)).orderBy(asc(messages.id)),
    ]);
    return { account: { name: user.name, email: user.email }, profile: profile ?? null, addresses, family, tastes, orders: past, help_tickets: tickets, ratings, messages: said };
  });

/** Deletes the account and everything linked to it. The database removes the linked rows itself. */
export const DELETE = (req: Request) =>
  respond(async () => {
    const user = await requireUser(req);
    if (((await readJson(req)) as { confirm?: unknown } | null)?.confirm !== "delete") throw new DomainError("INVALID_INPUT", "Please confirm that you want to delete your account.");
    await (await getDb()).delete(users).where(eq(users.id, user.id));
    return { deleted: true };
  });
