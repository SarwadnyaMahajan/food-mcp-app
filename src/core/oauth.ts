import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db, Tx } from "@/db/client";
import { mcpTokens, oauthClients, oauthCodes, oauthRefresh } from "@/db/schema";
import { issueToken } from "./tokens";

/**
 * Sign-in for outside assistants (OAuth 2.1 with PKCE), so nobody has to copy a token. It hands out the same tokens /mcp already
 * understands. Only hashes are stored, a code works once, and a stolen refresh token ends the whole connection when it is reused.
 */

const CODE_MINUTES = 5;
const ACCESS_HOURS = 8;
const REFRESH_DAYS = 30;

const secret = () => randomBytes(32).toString("base64url");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/** An error with a name from the OAuth standard. */
export class OAuthError extends Error {
  constructor(readonly code: "invalid_request" | "invalid_client" | "invalid_client_metadata" | "invalid_redirect_uri" | "invalid_grant" | "invalid_target" | "unsupported_grant_type" | "unsupported_response_type", message: string) {
    super(message);
  }
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Desktop assistants that open their own window again. Any other scheme could run code in the browser. */
const APPS = new Set(["cursor:", "vscode:", "vscode-insiders:", "claude:"]);
function mayReturnTo(uri: string): boolean {
  if (uri.length > 500 || !URL.canParse(uri)) return false;
  const u = new URL(uri);
  if (u.hash || u.username || u.password) return false;
  return u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname)) || APPS.has(u.protocol);
}
/** Exact, except that a program on the person's own computer picks a free port each time. */
function sameReturn(saved: string, asked: string): boolean {
  if (saved === asked) return true;
  if (!URL.canParse(saved) || !URL.canParse(asked)) return false;
  const [a, b] = [new URL(saved), new URL(asked)];
  if (a.protocol !== "http:" || !LOOPBACK.has(a.hostname)) return false;
  a.port = b.port = "";
  return a.href === b.href;
}

const Registration = z.object({
  client_name: z.string().trim().max(80).optional(),
  redirect_uris: z.array(z.string()).min(1).max(5),
  token_endpoint_auth_method: z.string().optional(),
});

/** Anyone may register an app. That alone gives it nothing: a signed-in person still has to agree. */
export async function registerClient(db: Db, input: unknown) {
  const parsed = Registration.safeParse(input);
  if (!parsed.success) throw new OAuthError("invalid_client_metadata", "redirect_uris is required, and client_name can have 80 characters.");
  const { redirect_uris, client_name } = parsed.data;
  if (!redirect_uris.every(mayReturnTo)) throw new OAuthError("invalid_redirect_uri", "A redirect URI must use https, or http on this computer.");
  const id = `app_${randomUUID()}`;
  const name = (client_name ?? "").replace(/[^\p{L}\p{N} ().,_-]/gu, "").trim() || "An assistant";
  await db.insert(oauthClients).values({ id, name, redirectUris: redirect_uris });
  // No secret: an app on someone's computer could not keep one. PKCE protects the exchange instead.
  return { client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
}

export type AuthorizeQuery = { client_id?: string; redirect_uri?: string; response_type?: string; code_challenge?: string; code_challenge_method?: string; resource?: string };
const sameUrl = (a: string, b: string) => a.replace(/\/$/, "") === b.replace(/\/$/, "");

/** Who is asking and where they want to return. Must pass before anything is sent to that address. */
export async function findClient(db: Db, q: AuthorizeQuery) {
  const [client] = q.client_id ? await db.select().from(oauthClients).where(eq(oauthClients.id, q.client_id)) : [];
  if (!client) throw new OAuthError("invalid_client", "We do not know this app. Remove the connection in your assistant and add it again.");
  if (!q.redirect_uri || !client.redirectUris.some((r) => sameReturn(r, q.redirect_uri!))) throw new OAuthError("invalid_redirect_uri", "This app asked to return to an address it did not register.");
  return { id: client.id, name: client.name, redirectUri: q.redirect_uri };
}

export function checkRequest(q: AuthorizeQuery, resource: string): string {
  if (q.response_type !== "code") throw new OAuthError("unsupported_response_type", "response_type must be code.");
  if (q.code_challenge_method !== "S256" || !/^[\w-]{43}$/.test(q.code_challenge ?? "")) throw new OAuthError("invalid_request", "PKCE with S256 is required.");
  if (q.resource && !sameUrl(q.resource, resource)) throw new OAuthError("invalid_target", "That resource is not on this server.");
  return q.code_challenge!;
}

/** The person agreed. The code goes to the app, which swaps it for tokens. */
export async function issueCode(db: Db, userId: string, q: AuthorizeQuery, readOnly: boolean, resource: string): Promise<{ code: string; redirectUri: string }> {
  const client = await findClient(db, q);
  const challenge = checkRequest(q, resource);
  const code = secret();
  await db.insert(oauthCodes).values({ codeHash: hash(code), clientId: client.id, userId, redirectUri: client.redirectUri, challenge, readOnly, expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) });
  return { code, redirectUri: client.redirectUri };
}

type Grant = { userId: string; clientId: string; readOnly: boolean; family: string };
async function issuePair(tx: Tx, g: Grant) {
  const refresh = `twr_${secret()}`;
  await tx.insert(oauthRefresh).values({ tokenHash: hash(refresh), ...g, expiresAt: new Date(Date.now() + REFRESH_DAYS * 86_400_000) });
  const access = await issueToken(tx, g.userId, g.readOnly, { ms: ACCESS_HOURS * 3_600_000, family: g.family });
  return { access_token: access, token_type: "Bearer" as const, expires_in: ACCESS_HOURS * 3_600, refresh_token: refresh, scope: g.readOnly ? "look" : "look order" };
}

async function endConnection(tx: Tx, family: string) {
  await tx.delete(oauthRefresh).where(eq(oauthRefresh.family, family));
  await tx.update(mcpTokens).set({ revokedAt: new Date() }).where(and(eq(mcpTokens.family, family), isNull(mcpTokens.revokedAt)));
}

/** Swaps a code or a refresh token for new tokens. */
export async function exchange(db: Db, form: Record<string, string>, resource: string) {
  if (form.resource && !sameUrl(form.resource, resource)) throw new OAuthError("invalid_target", "That resource is not on this server.");
  const refused = () => new OAuthError("invalid_grant", "This sign-in has ended or was already used. Connect again.");
  // Returned, not thrown, when a connection has to end: a throw would undo that.
  const pair = await db.transaction(async (tx) => {
    if (form.grant_type === "authorization_code") {
      const [row] = await tx.select().from(oauthCodes).where(eq(oauthCodes.codeHash, hash(form.code ?? ""))).for("update");
      if (!row || row.clientId !== form.client_id || row.redirectUri !== form.redirect_uri) return null;
      if (row.usedAt) return void (await endConnection(tx, row.codeHash)); // a second use means that somebody copied it
      const proof = createHash("sha256").update(form.code_verifier ?? "").digest("base64url");
      if (row.expiresAt <= new Date() || proof !== row.challenge) return null;
      await tx.update(oauthCodes).set({ usedAt: new Date() }).where(eq(oauthCodes.codeHash, row.codeHash));
      return issuePair(tx, { userId: row.userId, clientId: row.clientId, readOnly: row.readOnly, family: row.codeHash });
    }
    if (form.grant_type === "refresh_token") {
      const [row] = await tx.select().from(oauthRefresh).where(and(eq(oauthRefresh.tokenHash, hash(form.refresh_token ?? "")), gt(oauthRefresh.expiresAt, new Date()))).for("update");
      if (!row || row.clientId !== form.client_id) return null;
      if (row.usedAt) return void (await endConnection(tx, row.family));
      await tx.update(oauthRefresh).set({ usedAt: new Date() }).where(eq(oauthRefresh.tokenHash, row.tokenHash));
      return issuePair(tx, { userId: row.userId, clientId: row.clientId, readOnly: row.readOnly, family: row.family });
    }
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  });
  if (!pair) throw refused();
  return pair;
}
