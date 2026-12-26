import { and, asc, desc, eq, gt } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { chat, MAX_MESSAGE_LENGTH } from "@/agent/chat";
import { providersFromEnv } from "@/agent/llm";
import { summariseIfLong } from "@/agent/summary";
import { viewCart } from "@/core/cart";
import { DomainError } from "@/core/errors";
import { myGroup } from "@/core/groups";
import { trackOrder } from "@/core/orders";
import { waitsForCare } from "@/core/support";
import { getDb } from "@/db/client";
import { conversations, messages } from "@/db/schema";
import { cleanUpDaily } from "@/server/cleanup";
import { readJson, respond } from "@/server/http";
import { createQueue } from "@/server/queue";
import { createSharedLimiter } from "@/server/rate-limit";
import { requireCaller } from "@/server/session";
import { createSharedBreaker } from "@/server/shared-breaker";
import { isOff } from "@/server/switches";
import { startTrace } from "@/server/trace";
import { voiceReady } from "@/voice/elevenlabs";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const DAY_MS = 86_400_000;
const allowMessage = createSharedLimiter("chat", 30, 60_000);
/** Free AI quotas are small. After this, a user still gets rule-based mode. */
const allowModel = createSharedLimiter("llm-user", 40, DAY_MS);
const allowModelTotal = createSharedLimiter("llm-total", 400, DAY_MS);

const providers = providersFromEnv();
const breaker = createSharedBreaker();
/**
 * By our estimate the free AI plans together answer about 40 people a minute, at some four seconds each, so more than four at once
 * only means errors. Others wait a moment, and code answers when the line is long.
 */
const queue = createQueue("ai", { slots: 4, maxWaiting: 8, maxWaitMs: 8_000, leaseMs: 45_000 });

const Body = z.object({
  conversation_id: z.uuid().nullish(),
  text: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  client_message_id: z.string().min(8).max(64),
  spoken: z.boolean().optional(),
});

/** One chat by id, or the latest one, so a refresh loses nothing. */
export const GET = (req: Request) =>
  respond(async () => {
    const caller = await requireCaller(req);
    const db = await getDb();
    const asked = new URL(req.url).searchParams.get("id");
    if (asked !== null && !z.uuid().safeParse(asked).success) throw new DomainError("NOT_FOUND", "That chat does not exist.");
    const [latest] = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.userId, caller.userId), asked ? eq(conversations.id, asked) : gt(conversations.lastActiveAt, new Date(Date.now() - 30 * DAY_MS))))
      .orderBy(desc(conversations.lastActiveAt))
      .limit(1);
    if (asked && !latest) throw new DomainError("NOT_FOUND", "That chat does not exist.");
    // Without a chat there is no cart yet. The first message starts both.
    const here = latest && { ...caller, chatId: latest.id };
    const [history, cart, group, order, waiting] = await Promise.all([
      latest ? db.select({ id: messages.id, role: messages.role, text: messages.text, at: messages.createdAt }).from(messages).where(eq(messages.conversationId, latest.id)).orderBy(asc(messages.id)).limit(200) : [],
      here ? viewCart(db, here) : null,
      here ? myGroup(db, here) : null,
      trackOrder(db, caller).catch((err: unknown) => {
        if (err instanceof DomainError && err.code === "NOT_FOUND") return null;
        throw err;
      }),
      latest ? waitsForCare(db, latest.id) : false,
    ]);
    const active = order && order.status !== "DELIVERED" && order.status !== "CANCELLED" ? order : null;
    return { conversation_id: latest?.id ?? null, messages: history, cart, group, order: active, waiting_for_care: waiting, voice: voiceReady() && !(await isOff("voice")) };
  });

/** Streams one JSON event per line. */
export async function POST(req: Request): Promise<Response> {
  let caller: Awaited<ReturnType<typeof requireCaller>>;
  let body: z.output<typeof Body>;
  const db = await getDb();
  try {
    caller = await requireCaller(req);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) throw new DomainError("INVALID_INPUT", `Messages must have 1 to ${MAX_MESSAGE_LENGTH} characters.`);
    body = parsed.data;
    if (!(await allowMessage(caller.userId))) throw new DomainError("RATE_LIMITED", "You are sending messages too fast.", "Wait a minute and try again.");
  } catch (err) {
    return respond(() => Promise.reject(err));
  }

  const mayUseModel = async () => !(await isOff("ai")) && (await allowModel(caller.userId)) && (await allowModelTotal("all"));
  const trace = startTrace("genie-message");
  const answered = Promise.withResolvers<string | null>();
  // Runs once the reply has been sent, so nobody waits for it.
  after(async () => {
    const id = await answered.promise;
    if (id) await summariseIfLong(db, id, { providers, breaker, mayUseModel, queue, onUse: (use, io) => trace?.model(use, io, "chat-note") });
    if (id) await trace?.send();
    await cleanUpDaily(db);
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      // If the browser leaves, the answer still finishes and is saved.
      const send = (event: unknown) => {
        try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch {}
      };
      let id: string | null = null;
      try {
        id = await chat(
          db, caller, { conversationId: body.conversation_id ?? undefined, text: body.text, clientMessageId: body.client_message_id },
          { providers, breaker, mayUseModel, queue, spoken: body.spoken, trace }, send,
        );
      } catch (err) {
        send({ type: "error", message: err instanceof DomainError ? err.message : "Something went wrong. Please try again." });
      }
      answered.resolve(id);
      try { controller.close(); } catch {}
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
