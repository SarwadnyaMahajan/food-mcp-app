import { and, desc, eq, exists, gt, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { conversations, messages } from "@/db/schema";
import { respond } from "@/server/http";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

const MOST_CHATS = 30;
/** Long messages are cut here, so the list stays small. */
const text = (role: string, order: string) =>
  sql<string>`(select left(m.text, 90) from messages m where m.conversation_id = conversations.id ${sql.raw(role)} order by m.id ${sql.raw(order)} limit 1)`;

/** This person's chats, newest first, for the list beside the conversation. */
export const GET = (req: Request) =>
  respond(async () => {
    const caller = await requireCaller(req);
    const db = await getDb();
    const chats = await db
      .select({ id: conversations.id, at: conversations.lastActiveAt, title: text("and m.role = 'user'", "asc"), last: text("", "desc") })
      .from(conversations)
      .where(and(
        eq(conversations.userId, caller.userId), gt(conversations.lastActiveAt, new Date(Date.now() - 30 * 86_400_000)),
        exists(db.select({ one: sql`1` }).from(messages).where(eq(messages.conversationId, conversations.id))),
      ))
      .orderBy(desc(conversations.lastActiveAt))
      .limit(MOST_CHATS);
    return { chats };
  });
