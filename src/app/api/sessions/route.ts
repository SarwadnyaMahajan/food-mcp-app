import { and, desc, eq, gt, ne } from "drizzle-orm";
import { z } from "zod";
import { DomainError } from "@/core/errors";
import { revokeTokens } from "@/core/tokens";
import { getDb } from "@/db/client";
import { sessions } from "@/db/schema";
import { readJson, respond } from "@/server/http";
import { deviceName, requireSession } from "@/server/session";

export const dynamic = "force-dynamic";

const Body = z.union([z.strictObject({ id: z.string().min(1).max(64) }), z.strictObject({ others: z.literal(true) })]);

/** Where this person is signed in. Session tokens never leave the server, not even to their owner's page. */
export const GET = (req: Request) =>
  respond(async () => {
    const { session } = await requireSession(req);
    const rows = await (await getDb())
      .select({ id: sessions.id, userAgent: sessions.userAgent, createdAt: sessions.createdAt })
      .from(sessions).where(and(eq(sessions.userId, session.userId), gt(sessions.expiresAt, new Date()))).orderBy(desc(sessions.createdAt));
    return { sessions: rows.map((s) => ({ id: s.id, device: deviceName(s.userAgent), since: s.createdAt.toISOString(), current: s.id === session.id })) };
  });

/** Ends one session, or all others together with every assistant token. It works at once, because each request checks the database. */
export const DELETE = (req: Request) =>
  respond(async () => {
    const { session } = await requireSession(req);
    const body = Body.safeParse(await readJson(req));
    if (!body.success) throw new DomainError("INVALID_INPUT", "Choose a device to sign out.");
    const db = await getDb();
    const mine = eq(sessions.userId, session.userId);
    if ("others" in body.data) {
      await db.delete(sessions).where(and(mine, ne(sessions.id, session.id)));
      await revokeTokens(db, session.userId);
    } else {
      const gone = await db.delete(sessions).where(and(mine, eq(sessions.id, body.data.id))).returning({ id: sessions.id });
      if (!gone.length) throw new DomainError("NOT_FOUND", "That device is already signed out.");
    }
    return { done: true };
  });
