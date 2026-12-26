import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { ChatState } from "@/agent/state";
import { DomainError } from "@/core/errors";
import { getDb } from "@/db/client";
import { conversations, messages } from "@/db/schema";
import { readJson, respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";
import { requireCaller } from "@/server/session";
import { speak, speakable } from "@/voice/elevenlabs";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

const DAY_MS = 86_400_000;
const perMinute = createSharedLimiter("speak", 10, 60_000);
const perDay = createSharedLimiter("speak-user", 40, DAY_MS);
const allPerDay = createSharedLimiter("speak-total", 120, DAY_MS);
const Body = z.object({ conversation_id: z.uuid() });

/**
 * Reads Genie's latest reply in this chat aloud. It takes a chat id and never any text,
 * so nobody can use our voice quota to say something else.
 */
export async function POST(req: Request): Promise<Response> {
  let sound: ReadableStream<Uint8Array>;
  try {
    const caller = await requireCaller(req);
    const body = Body.safeParse(await readJson(req));
    if (!body.success) throw new DomainError("INVALID_INPUT", "That chat id is not valid.");
    const [reply] = await (await getDb())
      .select({ text: messages.text, state: conversations.state }).from(messages).innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(and(eq(conversations.id, body.data.conversation_id), eq(conversations.userId, caller.userId), eq(messages.role, "assistant")))
      .orderBy(desc(messages.id)).limit(1);
    if (!reply) throw new DomainError("NOT_FOUND", "There is nothing to read out.");
    if (!(await perMinute(caller.userId)) || !(await perDay(caller.userId)) || !(await allPerDay("all"))) throw new DomainError("VOICE_OFF", "Voice has reached its free limit for now.");
    const lang = (reply.state as ChatState).lang ?? "en";
    sound = await speak(speakable(reply.text, lang), lang);
  } catch (err) {
    return respond(() => Promise.reject(err));
  }
  return new Response(sound, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
}
