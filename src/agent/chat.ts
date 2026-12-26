import { randomUUID } from "node:crypto";
import type { ModelMessage } from "ai";
import { and, desc, eq, gt, isNull, lt, ne, or } from "drizzle-orm";
import { listAddresses } from "@/core/addresses";
import { saveAllergies } from "@/core/allergies";
import { DomainError } from "@/core/errors";
import { answerHistory, usualOrder } from "@/core/history";
import { addToCard, orderFor } from "@/core/family";
import { forThisCart, listPeople, peopleOf } from "@/core/people";
import { placesIn } from "@/core/places";
import { parseQuery } from "@/core/search";
import { listTickets } from "@/core/support";
import { forgetTaste, rememberTaste } from "@/core/tastes";
import type { Caller } from "@/core/tokens";
import type { Db } from "@/db/client";
import { conversations, messages } from "@/db/schema";
import { maskPii, restorePii, type Masked } from "@/privacy/mask";
import type { Trace } from "@/server/trace";
import { screen } from "./guard";
import { answer, type ChatEvent, type GenieDeps } from "./genie";
import { hinglish } from "./hinglish";
import { readEaters } from "./eaters";
import { romanise } from "./hindi";
import { newState, type ChatState } from "./state";
import { connectTools } from "./tools";

export const MAX_MESSAGE_LENGTH = 500;
/** Summaries normally keep this shorter. It is the limit when none could be written. */
const MOST_HISTORY = 12;
/** Longer than any answer can take, so a crashed request frees the chat by itself. */
const LEASE_MS = 90_000;

export type ChatInput = { conversationId?: string; text: string; clientMessageId: string };
export type ChatDeps = Pick<GenieDeps, "providers" | "breaker" | "mayUseModel" | "queue" | "mode" | "onUse" | "spoken"> & { trace?: Trace | null };

async function openConversation(db: Db, caller: Caller, id: string | undefined) {
  const busyUntil = new Date(Date.now() + LEASE_MS);
  if (!id) {
    const row = { id: randomUUID(), userId: caller.userId, state: newState(), busyUntil };
    await db.insert(conversations).values(row);
    return { ...row, summary: "", summaryUpTo: 0 };
  }
  const mine = and(eq(conversations.id, id), eq(conversations.userId, caller.userId));
  const [row] = await db
    .update(conversations)
    .set({ busyUntil })
    .where(and(mine, or(isNull(conversations.busyUntil), lt(conversations.busyUntil, new Date()))))
    .returning({ id: conversations.id, state: conversations.state, summary: conversations.summary, summaryUpTo: conversations.summaryUpTo });
  if (row) return { ...row, state: row.state as ChatState };
  if (await db.$count(conversations, mine)) throw new DomainError("BUSY", "I am still answering your last message.", "Wait a moment and try again.");
  throw new DomainError("NOT_FOUND", "That chat does not exist.");
}

/** The messages the summary does not cover yet. */
async function recentHistory(db: Db, conversationId: string, after: number): Promise<ModelMessage[]> {
  const rows = await db.select({ role: messages.role, text: messages.text }).from(messages).where(and(eq(messages.conversationId, conversationId), gt(messages.id, after), ne(messages.role, "care"))).orderBy(desc(messages.id)).limit(MOST_HISTORY);
  // An earlier attempt to give the AI orders is not read to it now either, and Genie's own answer may have quoted it.
  return rows.reverse().map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: screen(m.text).length ? "[message left out]" : m.text }));
}

/**
 * Handles one chat message from start to finish. Personal details are masked first, so neither the
 * database nor any model sees them. Only the person who typed them gets them back.
 * Returns the conversation id, so the caller can tidy up long chats afterwards.
 */
export async function chat(db: Db, caller: Caller, input: ChatInput, deps: ChatDeps, send: (event: ChatEvent | { type: "start"; conversationId: string } | { type: "error"; message: string }) => void): Promise<string> {
  const conversation = await openConversation(db, caller, input.conversationId);
  const { id } = conversation;
  const state = conversation.state;
  const { trace } = deps;
  // The same id is in our logs. It is random, and LangSmith groups one chat's messages by it.
  trace?.note({ thread_id: id, spoken: !!deps.spoken });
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
    const signs = screen(input.text);
    trace?.note({ guard: signs });
    if (safe) trace?.asked(masked.text);
    if (signs.length) console.error(JSON.stringify({ level: "warn", source: "guard", conversationId: id, signs }));
    const history = safe ? await recentHistory(db, id, conversation.summaryUpTo) : [];
    const saved = await db
      .insert(messages)
      .values({ conversationId: id, role: "user", text: safe ? masked.text : "[message hidden]", clientMessageId: input.clientMessageId })
      .onConflictDoNothing()
      .returning({ id: messages.id });
    if (!saved.length) {
      send({ type: "done", answeredBy: "duplicate" });
      return id;
    }

    const mine = { ...caller, chatId: id };
    const cards = await listPeople(db, caller.userId);
    // Read before anything is searched, so every dish is checked for them from the start.
    const eaters = readEaters(romanise(masked.text), cards.map((c) => c.name));
    if (eaters) await orderFor(db, mine, cards.filter((c) => eaters.names.includes(c.name)));
    const here = await forThisCart(db, mine);
    tools = await connectTools(here);
    await answer(
      {
        ...deps,
        mode: safe && !signs.length ? deps.mode : "rules",
        notes: conversation.summary,
        onUse: (use, io) => {
          deps.onUse?.(use, io);
          trace?.model(use, io);
        },
        call: tools.call,
        check: async (subject) => {
          const q = await parseQuery(db, subject);
          return { unknown: q.words, unchecked: q.unchecked };
        },
        places: () => placesIn(db, here.profile.city),
        addresses: () => listAddresses(db, caller.userId),
        memory: {
          tickets: () => listTickets(db, caller.userId),
          usual: (q) => usualOrder(db, caller.userId, q),
          history: (q) => answerHistory(db, caller.userId, q),
          remember: (words, liking) => rememberTaste(db, caller.userId, words, liking),
          eaters,
          card: async (name, found) => {
            const card = await addToCard(db, caller.userId, name, found);
            const now = await listPeople(db, caller.userId);
            const already = await peopleOf(db, id, caller.userId);
            if (card) await orderFor(db, mine, now.filter((p) => p.id === card.id || already.some((a) => a.id === p.id)));
            return card?.name;
          },
          people: () => Promise.resolve(cards.map((c) => c.name)),
          allergies: (found) => saveAllergies(db, caller.userId, found),
          forget: (words) => forgetTaste(db, caller.userId, words),
        },
        emit: (event) => {
          if (event.type === "tool") trace?.tool(event);
          else if (event.type === "done") trace?.note({ answered_by: event.answeredBy });
          else if (event.type === "waiting") trace?.note({ waited_in_line: true });
          if (event.type !== "text") return send(event);
          replies.push(event.text);
          send({ type: "text", text: restorePii(event.text, masked.originals) });
        },
      },
      state, masked.text, history,
    );
    if (replies.length) await db.insert(messages).values({ conversationId: id, role: "assistant", text: safeToSave ? replies.join("\n") : "[reply hidden]" });
  } catch (err) {
    trace?.failed(err instanceof Error ? err.name : "unknown");
    state.pending = undefined; // after a failure, an old "yes" must not order anything
    console.error(JSON.stringify({ level: "error", source: "chat", conversationId: id, message: err instanceof Error ? err.message : "unknown" }));
    const sorry = "Something went wrong on my side. Nothing new was ordered unless you see an order above. Please try again.";
    send({ type: "error", message: state.lang === "hi" ? hinglish(sorry) : sorry });
  } finally {
    if (safeToSave && replies.length) trace?.answered(replies.join("\n"));
    trace?.end();
    await tools?.close().catch(() => {});
    await db.update(conversations).set({ state, busyUntil: null, lastActiveAt: new Date() }).where(eq(conversations.id, id));
  }
  return id;
}
