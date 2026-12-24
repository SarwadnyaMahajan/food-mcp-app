import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { mcpTokens, profiles, users } from "@/db/schema";
import { EVAL_TOKEN_TTL_DAYS, type City } from "./constants";
import { parseProfile, type Profile } from "./profile";

const TOKEN = /^twg_[A-Za-z0-9_-]{43}$/;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Creates a fresh, isolated user for automated tests. The raw token is returned once and never stored. */
export async function createEvalUser(db: Db, input: unknown): Promise<{ token: string }> {
  const profile = parseProfile(input);
  const userId = randomUUID();
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await db.transaction(async (tx) => {
    await tx.insert(users).values({ id: userId, name: "Eval user", email: `${userId}@eval.invalid`, isEval: true });
    await tx.insert(profiles).values({ userId, ...profile, address: `${profile.city} city centre` });
    await tx.insert(mcpTokens).values({
      tokenHash: hashToken(token),
      userId,
      expiresAt: new Date(Date.now() + EVAL_TOKEN_TTL_DAYS * 86_400_000),
    });
  });
  return { token };
}

export type Caller = { userId: string; profile: Profile };

/** Returns null for any missing, malformed, expired or revoked token, without saying which. */
export async function authenticate(db: Db, authorization: string | null): Promise<Caller | null> {
  const token = authorization?.match(/^Bearer +(\S+)$/i)?.[1];
  if (!token || !TOKEN.test(token)) return null;
  const [row] = await db
    .select({ profile: profiles })
    .from(mcpTokens)
    .innerJoin(profiles, eq(profiles.userId, mcpTokens.userId))
    .where(and(eq(mcpTokens.tokenHash, hashToken(token)), gt(mcpTokens.expiresAt, new Date()), isNull(mcpTokens.revokedAt)))
    .limit(1);
  if (!row) return null;
  const { userId, diet, allergens, city, budget, lat, lng } = row.profile;
  return { userId, profile: { diet, allergens, city: city as City, budget, lat, lng } };
}
