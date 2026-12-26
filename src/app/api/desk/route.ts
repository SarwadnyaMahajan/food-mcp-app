import { z } from "zod";
import { DomainError } from "@/core/errors";
import { answerTicket, deskTickets, MOST_WORDS } from "@/core/support";
import { getDb } from "@/db/client";
import { deskCookie, requireDesk } from "@/server/desk";
import { clientIp, readJson, respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";
import { assertSameOrigin } from "@/server/session";

export const dynamic = "force-dynamic";
/** Slows down guessing the key. */
const allow = createSharedLimiter("desk", 10, 15 * 60_000);
const Answer = z.object({ id: z.string().max(20), reply: z.string().trim().min(1).max(MOST_WORDS) });

export const GET = (req: Request) =>
  respond(async () => {
    requireDesk(req);
    return { tickets: await deskTickets(await getDb()) };
  });

/** Opens the desk with its key. */
export async function POST(req: Request): Promise<Response> {
  let cookie = "";
  const res = await respond(async () => {
    assertSameOrigin(req);
    if (!(await allow(clientIp(req)))) throw new DomainError("RATE_LIMITED", "Too many attempts.", "Wait 15 minutes and try again.");
    cookie = deskCookie(((await readJson(req)) as { key?: unknown } | null)?.key);
    return { open: true };
  });
  if (cookie) res.headers.append("set-cookie", cookie);
  return res;
}

/** Answers one ticket. */
export const PUT = (req: Request) =>
  respond(async () => {
    assertSameOrigin(req);
    requireDesk(req);
    const body = Answer.safeParse(await readJson(req));
    if (!body.success) throw new DomainError("INVALID_INPUT", `An answer needs 1 to ${MOST_WORDS} characters.`);
    const db = await getDb();
    await answerTicket(db, body.data.id, body.data.reply);
    return { tickets: await deskTickets(db) };
  });
