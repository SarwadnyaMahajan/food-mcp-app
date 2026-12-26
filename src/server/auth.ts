import { hkdfSync } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { and, desc, eq, inArray } from "drizzle-orm";
import { after } from "next/server";
import { revokeTokens } from "@/core/tokens";
import { getDb, type Db } from "@/db/client";
import * as schema from "@/db/schema";
import { mailOn, sendMail } from "./mail";

/** Uses BETTER_AUTH_SECRET, or a key derived from the database URL, which is itself secret. */
function authSecret(): string {
  if (process.env.BETTER_AUTH_SECRET) return process.env.BETTER_AUTH_SECRET;
  if (process.env.DATABASE_URL) return Buffer.from(hkdfSync("sha256", process.env.DATABASE_URL, "twiggy", "session-signing", 32)).toString("hex");
  if (process.env.VERCEL) throw new Error("BETTER_AUTH_SECRET is not set");
  return "local-development-only-not-a-secret";
}

export const siteUrl = () =>
  process.env.BETTER_AUTH_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

/** Without both settings the Google button is hidden. */
export const googleOn = () => !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;

/** Google hands over keys to the person's Google account. We only need to know who they are, so none are kept. */
const TOKENS = ["accessToken", "refreshToken", "idToken"] as const;
const dropTokens = async (account: object) => ({ data: Object.fromEntries(TOKENS.filter((t) => t in account).map((t) => [t, null])) });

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
    emailAndPassword: {
      enabled: true, minPasswordLength: 8, maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 30 * 60,
      // Whoever knew the old password is out everywhere, connected assistants included.
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => revokeTokens(db, user.id),
      ...(mailOn() && {
        sendResetPassword: ({ user, token }: { user: { email: string }; token: string }) =>
          sendMail(user.email, "Your new Twiggy password", `Someone asked for a new password for this address. If it was you, open this link within 30 minutes:\n\n${siteUrl()}/reset?token=${encodeURIComponent(token)}\n\nIf it was not you, ignore this email. Your password stays the same.`),
      }),
    },
    ...(mailOn() && {
      emailVerification: {
        sendOnSignUp: true,
        expiresIn: 86_400,
        sendVerificationEmail: ({ user, url }: { user: { email: string }; url: string }) =>
          sendMail(user.email, "Confirm your email for Twiggy", `Open this link to confirm your email address:\n\n${url}\n\nIf you did not sign up for Twiggy Genie, ignore this email.`),
      },
    }),
    // Google joins an existing account only if both sides have confirmed the address, which is the library's default. So nobody can
    // sign up with a stranger's email and wait for them to arrive through Google. Others connect it in their profile while signed in.
    ...(googleOn() && {
      socialProviders: {
        google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET!, prompt: "select_account" as const, mapProfileToUser: () => ({ image: undefined }) },
      },
    }),
    onAPIError: { errorURL: `${siteUrl()}/` },
    // The reply does not wait for the mail server, so its speed cannot show whether an address has an account.
    // Said outright because the library switches this check off in tests: nobody is sent on to another site.
    advanced: { disableOriginCheck: false, backgroundTasks: { handler: (work) => { try { after(() => work); } catch { void work; } } } },
    session: { expiresIn: 7 * 86_400, updateAge: 86_400 },
    databaseHooks: {
      account: { create: { before: dropTokens }, update: { before: dropTokens } },
      session: { create: { after: async (s) => { await dropOldest(db, s.userId).catch(() => console.error("old sessions were not removed")); } } },
    },
    // These would hand every session token to the page. /api/sessions does the same job without them.
    disabledPaths: ["/list-sessions", "/revoke-session", "/revoke-sessions", "/revoke-other-sessions"],
    // Our own limiter covers these routes and works across instances.
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
  });

let auth: ReturnType<typeof createAuth> | undefined;
export const getAuth = async () => (auth ??= createAuth(await getDb()));
