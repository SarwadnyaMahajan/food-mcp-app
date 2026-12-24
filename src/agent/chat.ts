import { randomUUID } from "node:crypto";
import type { ModelMessage } from "ai";
import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { DomainError } from "@/core/errors";
import { parseQuery } from "@/core/search";
import type { Caller } from "@/core/tokens";
import type { Db } from "@/db/client";
import { conversations, messages } from "@/db/schema";
import { maskPii, restorePii, type Masked } from "@/privacy/mask";
import { answer, type ChatEvent, type GenieDeps } from "./genie";
import { newState, type ChatState } from "./state";
import { connectTools } from "./tools";

export const MAX_MESSAGE_LENGTH = 500;
const HISTORY = 6;
/** Longer than any answer can take, so a crashed request frees the chat by itself. */
const LEASE_MS = 90_000;

export type ChatInput = { conversationId?: string; text: string; clientMessageId: string };
export type ChatDeps = Pick<GenieDeps, "providers" | "breaker" | "mayUseModel" | "mode">;

async function openConversation(db: Db, caller: Caller, id: string | undefined) {
  const busyUntil = new Date(Date.now() + LEASE_MS);
  if (!id) {
    const row = { id: randomUUID(), userId: caller.userId, state: newState(), busyUntil };
    await db.insert(conversations).values(row);
    return { id: row.id, state: row.state };
  }
  const mine = and(eq(conversations.id, id), eq(conversations.userId, caller.userId));
  const [row] = await db
    .update(conversations)
    .set({ busyUntil })
    .where(and(mine, or(isNull(conversations.busyUntil), lt(conversations.busyUntil, new Date()))))
    .returning({ id: conversations.id, state: conversations.state });
  if (row) return { id: row.id, state: row.state as ChatState };
  if (await db.$count(conversations, mine)) throw new DomainError("BUSY", "I am still answering your last message.", "Wait a moment and try again.");
  throw new DomainError("NOT_FOUND", "That chat does not exist.");
}

async function recentHistory(db: Db, conversationId: string): Promise<ModelMessage[]> {
  const rows = await db.select({ role: messages.role, text: messages.text }).from(messages).where(eq(messages.conversationId, conversationId)).orderBy(desc(messages.id)).limit(HISTORY);
  return rows.reverse().map((m) => ({ role: m.role, content: m.text }));
}

/**
 * Handles one chat message from start to finish. Personal details are masked first, so neither the
 * database nor any model sees them. Only the person who typed them gets them back.
 */
export async function chat(db: Db, caller: Caller, input: ChatInput, deps: ChatDeps, send: (event: ChatEvent | { type: "start"; conversationId: string } | { type: "error"; message: string }) => void): Promise<void> {
  const conversation = await openConversation(db, caller, input.conversationId);
  const { id } = conversation;
  const state = conversation.state;
  send({ type: "start", conversationId: id });

  const replies: string[] = [];
  let safeToSave = true;
  let tools: Awaited<ReturnType<typeof connectTools>> | undefined;
  try {
    let masked: Masked;
    let safe = true;
    try {
      masked = maskPii(input.text, state.maskCounts);
      state.maskCounts = masked.counts;
    } catch {
      // Without masking, nothing may be stored or sent to a model.
      safe = false;
      safeToSave = false;
      masked = { text: input.text, originals: new Map(), counts: state.maskCounts };
    }
    const history = safe ? await recentHistory(db, id) : [];
    const saved = await db
      .insert(messages)
      .values({ conversationId: id, role: "user", text: safe ? masked.text : "[message hidden]", clientMessageId: input.clientMessageId })
      .onConflictDoNothing()
      .returning({ id: messages.id });
    if (!saved.length) return send({ type: "done", answeredBy: "duplicate" });

    tools = await connectTools(caller);
    await answer(
      {
        ...deps,
        mode: safe ? deps.mode : "rules",
        call: tools.call,
        understands: async (subject) => {
          const q = await parseQuery(db, subject);
          return q.words.length === 0 && q.unchecked.length === 0;
        },
        emit: (event) => {
          if (event.type !== "text") return send(event);
          replies.push(event.text);
          send({ type: "text", text: restorePii(event.text, masked.originals) });
        },
      },
      state, masked.text, history,
    );
    if (replies.length) await db.insert(messages).values({ conversationId: id, role: "assistant", text: safeToSave ? replies.join("\n") : "[reply hidden]" });
  } catch (err) {
    state.pending = undefined; // after a failure, an old "yes" must not order anything
    console.error(JSON.stringify({ level: "error", source: "chat", conversationId: id, message: err instanceof Error ? err.message : "unknown" }));
    send({ type: "error", message: "Something went wrong on my side. Nothing new was ordered unless you see an order above. Please try again." });
  } finally {
    await tools?.close().catch(() => {});
    await db.update(conversations).set({ state, busyUntil: null, lastActiveAt: new Date() }).where(eq(conversations.id, id));
  }
}
