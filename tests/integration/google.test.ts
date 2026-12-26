import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Connection } from "@/db/client";
import { accounts, users } from "@/db/schema";

const SITE = "http://localhost:3000";
let c: Connection;
let auth: { handler: (req: Request) => Promise<Response> };
let person: { sub: string; email: string; email_verified: boolean };

beforeAll(async () => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "client");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "hidden");
  const { connectEmbedded } = await import("@/db/client");
  c = await connectEmbedded();
  await c.migrate();
  auth = (await import("@/server/auth")).createAuth(c.db);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  // Google's answer when our server swaps the code.
  vi.stubGlobal("fetch", async () => Response.json({ access_token: "google-key", refresh_token: "google-key", token_type: "Bearer", expires_in: 3600, scope: "openid email profile", id_token: `${part({ alg: "RS256" })}.${part({ iss: "https://accounts.google.com", aud: "client", name: "Asha", picture: "https://x.test/me.png", exp: Date.now() / 1000 + 3600, iat: Date.now() / 1000, ...person })}.x` }));
});
afterAll(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); return c.close(); });

const cookies = (res: Response) => res.headers.getSetCookie().map((v) => v.split(";")[0]).join("; ");
const post = (path: string, body: object, cookie = "") => auth.handler(new Request(`${SITE}/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", origin: SITE, cookie }, body: JSON.stringify(body) }));
/** Presses the button, agrees at Google, and returns where the browser ends up. */
async function google(who: typeof person, { path = "/sign-in/social", next = "/", cookie = "", browser }: { path?: string; next?: string; cookie?: string; browser?: string } = {}) {
  person = who;
  const start = await post(path, { provider: "google", callbackURL: next, errorCallbackURL: next }, cookie);
  expect(start.status).toBe(200);
  const url = new URL(((await start.json()) as { url: string }).url);
  const back = await auth.handler(new Request(`${SITE}/api/auth/callback/google?code=x&state=${url.searchParams.get("state")}`, { headers: { cookie: browser ?? `${cookie}; ${cookies(start)}` } }));
  return { url, to: back.headers.get("location"), signedIn: cookies(back).includes("session_token=") && !cookies(back).includes("session_token=;") };
}
const linked = async (email: string) => (await c.db.select({ provider: accounts.providerId, access: accounts.accessToken, refresh: accounts.refreshToken, id: accounts.idToken, image: users.image }).from(accounts).innerJoin(users, eq(users.id, accounts.userId)).where(eq(users.email, email)));

it("signs a new person in, asks Google only who they are, and keeps none of its keys", async () => {
  const asha = { sub: "1", email: "asha@twiggy.test", email_verified: true };
  // The page that connects Claude comes back with its whole address.
  const next = `/oauth/authorize?${new URLSearchParams({ client_id: "a", redirect_uri: "https://claude.ai/api/mcp/auth_callback", state: "s+/=" })}`;
  const first = await google(asha, { next });
  expect(first).toMatchObject({ to: next, signedIn: true });
  expect(first.url.origin).toBe("https://accounts.google.com");
  expect(first.url.searchParams.get("scope")!.split(" ").sort()).toEqual(["email", "openid", "profile"]);
  expect(first.url.searchParams.get("redirect_uri")).toBe(`${SITE}/api/auth/callback/google`);
  expect(await google(asha)).toMatchObject({ to: "/", signedIn: true });
  expect(await linked(asha.email)).toEqual([{ provider: "google", access: null, refresh: null, id: null, image: null }]);
});

it("does not join an account whose address nobody confirmed, until its owner connects Google", async () => {
  const joined = await post("/sign-up/email", { name: "Ravi", email: "ravi@twiggy.test", password: "first-password" });
  const ravi = { sub: "2", email: "ravi@twiggy.test", email_verified: true };
  expect(await google(ravi)).toMatchObject({ to: "/?error=account_not_linked", signedIn: false });
  const connect = { path: "/link-social", next: "/profile", cookie: cookies(joined) };
  expect((await google({ sub: "3", email: "other@twiggy.test", email_verified: true }, connect)).to).toMatch(/^\/profile\?error=email_does/);
  expect(await linked(ravi.email)).toHaveLength(1);
  expect((await google(ravi, connect)).to).toBe("/profile");
  expect(await google(ravi)).toMatchObject({ to: "/", signedIn: true });
  expect((await linked(ravi.email)).every((a) => !a.access && !a.refresh && !a.id)).toBe(true);
});

it("refuses an answer that started in another browser, and a way out to another site", async () => {
  expect(await google({ sub: "4", email: "eve@twiggy.test", email_verified: true }, { browser: "" })).toMatchObject({ to: "/?error=state_mismatch", signedIn: false });
  expect(await linked("eve@twiggy.test")).toHaveLength(0);
  for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test"]) expect((await post("/sign-in/social", { provider: "google", callbackURL: bad })).status).toBe(403);
});
