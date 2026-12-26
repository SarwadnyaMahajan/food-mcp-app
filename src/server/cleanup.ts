import { and, eq, exists, gt, isNotNull, isNull, like, lt, not, notExists } from "drizzle-orm";
import type { Db } from "@/db/client";
import { confirmations, conversations, groups, mcpTokens, oauthClients, oauthCodes, oauthRefresh, sessions, users } from "@/db/schema";
import { createSharedLimiter } from "./rate-limit";

const DAY_MS = 86_400_000;
export const KEEP_DAYS = 30;

/** Deletes what nobody can use any more. Linked rows go with it. Real accounts and their orders are never touched. */
export async function cleanUp(db: Db, now = new Date()): Promise<void> {
  const old = new Date(now.getTime() - KEEP_DAYS * DAY_MS);
  const aDayAgo = new Date(now.getTime() - DAY_MS);
  await db.delete(conversations).where(lt(conversations.lastActiveAt, old));
  await db.delete(groups).where(lt(groups.expiresAt, old));
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  // Used confirmations stay: the safety audit needs them as proof for each order.
  await db.delete(confirmations).where(and(lt(confirmations.expiresAt, aDayAgo), isNull(confirmations.consumedAt)));
  // Sign-ins of outside assistants that have run out, and apps nobody is connected to.
  await db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, aDayAgo));
  await db.delete(oauthRefresh).where(lt(oauthRefresh.expiresAt, now));
  await db.delete(mcpTokens).where(and(isNotNull(mcpTokens.family), lt(mcpTokens.expiresAt, aDayAgo)));
  await db.delete(oauthClients).where(and(lt(oauthClients.createdAt, old), notExists(db.select({ id: oauthRefresh.clientId }).from(oauthRefresh).where(eq(oauthRefresh.clientId, oauthClients.id)))));
  // Test users, once their last token has run out.
  const anyToken = db.select({ id: mcpTokens.userId }).from(mcpTokens).where(eq(mcpTokens.userId, users.id));
  const liveToken = db.select({ id: mcpTokens.userId }).from(mcpTokens).where(and(eq(mcpTokens.userId, users.id), gt(mcpTokens.expiresAt, now)));
  await db.delete(users).where(and(eq(users.isEval, true), exists(anyToken), not(exists(liveToken))));
  // Guests have a random password they never saw, so without a session nobody can get back in.
  const session = db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, users.id));
  await db.delete(users).where(and(like(users.email, "guest-%@example.com"), lt(users.createdAt, old), notExists(session)));
}

const mayRun = createSharedLimiter("cleanup", 1, DAY_MS);

/** Free hosting has no scheduler we rely on, so the first visitor of the day triggers this after their reply is sent. */
export async function cleanUpDaily(db: Db): Promise<void> {
  try {
    if (await mayRun("all")) await cleanUp(db);
  } catch (err) {
    console.error(JSON.stringify({ level: "error", source: "cleanup", message: err instanceof Error ? err.message : "unknown" }));
  }
}
