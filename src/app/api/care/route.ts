import { and, asc, eq } from "drizzle-orm";
import { waitsForCare } from "@/core/support";
import { getDb } from "@/db/client";
import { messages } from "@/db/schema";
import { respond } from "@/server/http";
import { inChat, requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

/** Answers from the care team in one of this person's chats, and whether another one may still come. */
export const GET = (req: Request) =>
  respond(async () => {
    const { chatId } = await inChat(await requireCaller(req), new URL(req.url).searchParams.get("chat"));
    const db = await getDb();
    const [answers, waiting] = await Promise.all([
      db.select({ id: messages.id, role: messages.role, text: messages.text, at: messages.createdAt }).from(messages).where(and(eq(messages.conversationId, chatId!), eq(messages.role, "care"))).orderBy(asc(messages.id)),
      waitsForCare(db, chatId!),
    ]);
    return { answers, waiting };
  });
