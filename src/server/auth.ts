import { hkdfSync } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import * as schema from "@/db/schema";

/** Uses BETTER_AUTH_SECRET, or a key derived from the database URL, which is itself secret. */
function authSecret(): string {
  if (process.env.BETTER_AUTH_SECRET) return process.env.BETTER_AUTH_SECRET;
  if (process.env.DATABASE_URL) return Buffer.from(hkdfSync("sha256", process.env.DATABASE_URL, "twiggy", "session-signing", 32)).toString("hex");
  if (process.env.VERCEL) throw new Error("BETTER_AUTH_SECRET is not set");
  return "local-development-only-not-a-secret";
}

export const siteUrl = () =>
  process.env.BETTER_AUTH_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

/** Signing in on one more device than this signs out the one used longest ago. */
export const MOST_DEVICES = 10;

async function dropOldest(db: Db, userId: string): Promise<void> {
  const extra = await db.select({ id: schema.sessions.id }).from(schema.sessions).where(eq(schema.sessions.userId, userId)).orderBy(desc(schema.sessions.updatedAt), desc(schema.sessions.createdAt)).offset(MOST_DEVICES);
  if (extra.length) await db.delete(schema.sessions).where(and(eq(schema.sessions.userId, userId), inArray(schema.sessions.id, extra.map((s) => s.id))));
}

export const createAuth = (db: Db) =>
  betterAuth({
    baseURL: siteUrl(),
    secret: authSecret(),
    database: drizzleAdapter(db, { provider: "pg", schema, usePlural: true, transaction: true }),
    emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128 },
    session: { expiresIn: 7 * 86_400, updateAge: 86_400 },
    databaseHooks: { session: { create: { after: async (s) => { await dropOldest(db, s.userId).catch(() => console.error("old sessions were not removed")); } } } },
    // These would hand every session token to the page. /api/sessions does the same job without them.
    disabledPaths: ["/list-sessions", "/revoke-session", "/revoke-sessions", "/revoke-other-sessions"],
    // Our own limiter covers these routes and works across instances.
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
  });

let auth: ReturnType<typeof createAuth> | undefined;
export const getAuth = async () => (auth ??= createAuth(await getDb()));
