import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db, Tx } from "@/db/client";
import { mcpTokens, oauthRefresh, profiles, users } from "@/db/schema";
import { atChosenAddress } from "./addresses";
import { EVAL_TOKEN_TTL_DAYS, type City } from "./constants";
import { parseProfile, type Profile } from "./profile";

const TOKEN = /^twg_[A-Za-z0-9_-]{43}$/;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function issueToken(tx: Db | Tx, userId: string, readOnly = false, app?: { ms: number; family: string }): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await tx.insert(mcpTokens).values({ tokenHash: hashToken(token), userId, readOnly, family: app?.family, expiresAt: new Date(Date.now() + (app?.ms ?? EVAL_TOKEN_TTL_DAYS * 86_400_000)) });
  return token;
}

/** Gives a signed-in user a token to copy. An earlier copied token stops working. Apps that signed in stay connected. */
export const replaceToken = (db: Db, userId: string, readOnly = false): Promise<string> =>
  db.transaction(async (tx) => {
    await tx.update(mcpTokens).set({ revokedAt: new Date() }).where(and(eq(mcpTokens.userId, userId), isNull(mcpTokens.family), isNull(mcpTokens.revokedAt)));
    return issueToken(tx, userId, readOnly);
  });

/** Ends every token and every connected app. */
export async function revokeTokens(db: Db | Tx, userId: string): Promise<void> {
  await db.delete(oauthRefresh).where(eq(oauthRefresh.userId, userId));
  await db.update(mcpTokens).set({ revokedAt: new Date() }).where(and(eq(mcpTokens.userId, userId), isNull(mcpTokens.revokedAt)));
}

/** Creates a fresh, isolated user for automated tests. The raw token is returned once and never stored. */
export async function createEvalUser(db: Db, input: unknown): Promise<{ token: string }> {
  const profile = parseProfile(input);
  const userId = randomUUID();
  let token = "";
  await db.transaction(async (tx) => {
    await tx.insert(users).values({ id: userId, name: "Eval user", email: `${userId}@eval.invalid`, isEval: true });
    await tx.insert(profiles).values({ userId, ...profile, address: `${profile.city} city centre` });
    token = await issueToken(tx, userId);
  });
  return { token };
}

export type Caller = { userId: string; profile: Profile; /** Each chat has its own cart. Empty for an outside assistant. Always checked to be this user's chat. */ chatId?: string; /** Signed in with a look-only token. */ readOnly?: boolean };

/** Returns null for any missing, malformed, expired or revoked token, without saying which. */
export async function authenticate(db: Db, authorization: string | null): Promise<Caller | null> {
  const token = authorization?.match(/^Bearer +(\S+)$/i)?.[1];
  if (!token || !TOKEN.test(token)) return null;
  const [row] = await db
    .select({ profile: profiles, readOnly: mcpTokens.readOnly })
    .from(mcpTokens)
    .innerJoin(profiles, eq(profiles.userId, mcpTokens.userId))
    .where(and(eq(mcpTokens.tokenHash, hashToken(token)), gt(mcpTokens.expiresAt, new Date()), isNull(mcpTokens.revokedAt)))
    .limit(1);
  if (!row) return null;
  const { userId, diet, allergens, city, budget, lat, lng } = row.profile;
  return atChosenAddress(db, { userId, readOnly: row.readOnly, profile: { diet, allergens, city: city as City, budget, lat, lng } });
}
