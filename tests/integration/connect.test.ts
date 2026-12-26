import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chat } from "@/agent/chat";
import type { ChatEvent } from "@/agent/genie";
import { auditOrders } from "@/audit/audit";
import { addToCart } from "@/core/cart";
import { placeOrder, previewOrder, trackOrder } from "@/core/orders";
import type { Caller } from "@/core/tokens";
import type { Connection, Db } from "@/db/client";
import { dishes, oauthCodes, oauthRefresh, orders, restaurants } from "@/db/schema";
import { createBreaker } from "@/server/breaker";
import { mcpClient, newUser, seededDb } from "../helpers";

let connection: Connection;
let db: Db;
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => Promise<void>) => void work() }));
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
const auth = await import("@/app/api/auth/[...all]/route");
const profile = await import("@/app/api/profile/route");
const tokens = await import("@/app/api/profile/token/route");
const register = await import("@/app/oauth/register/route");
const token = await import("@/app/oauth/token/route");
const approve = await import("@/app/api/oauth/approve/route");
const resource = await import("@/app/.well-known/oauth-protected-resource/[[...path]]/route");
const server = await import("@/app/.well-known/oauth-authorization-server/route");
const mcp = await import("@/app/mcp/route");
beforeAll(async () => { connection = await seededDb(); db = connection.db; });
afterAll(() => connection.close());

/** A cart worth at least this much, from one kitchen. */
async function fill(me: Caller, atLeast: number) {
  const [dish] = await db.select({ id: dishes.id, price: dishes.price }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(restaurants.city, "Bengaluru")).orderBy(dishes.id);
  return addToCart(db, me, { dishId: dish!.id, quantity: Math.ceil(atLeast / dish!.price) });
}

describe("offers and paying", () => {
  it("never uses an offer nobody asked for", async () => {
    const me = await newUser(db);
    const cart = await fill(me, 400);
    expect(await previewOrder(db, me)).toMatchObject({ subtotal: cart.total, discount: 0, offer_code: "", total: cart.total, payment: "cash" });
  });
  it("takes a real offer off once, saves it with the order, and passes the audit", async () => {
    const me = await newUser(db);
    const { total } = await fill(me, 400);
    const bill = await previewOrder(db, me, { offerCode: "genie50", payment: "upi_demo" });
    expect(bill).toMatchObject({ subtotal: total, discount: 50, offer_code: "GENIE50", total: total - 50, payment: "upi_demo" });
    const order = await placeOrder(db, me, bill.confirmation_id);
    expect(await trackOrder(db, me, order.order_id)).toMatchObject({ total: total - 50, discount: 50, offer_code: "GENIE50", payment: "upi_demo" });
    await fill(me, 400);
    expect((await previewOrder(db, me)).discount).toBe(0);
    expect((await auditOrders(db)).clean).toBe(true);
    await db.update(orders).set({ discount: 90, total: total - 90 }).where(eq(orders.id, order.order_id));
    expect((await auditOrders(db)).clean).toBe(false);
    await db.update(orders).set({ discount: 50, total: total - 50 }).where(eq(orders.id, order.order_id));
  });
  it("refuses made-up and too small offers, and an old bill after a change", async () => {
    const me = await newUser(db);
    await fill(me, 1);
    await expect(previewOrder(db, me, { offerCode: "FREE100" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(previewOrder(db, me, { offerCode: "FEAST100" })).rejects.toMatchObject({ code: "OFFER_NOT_USABLE" });
    const old = await previewOrder(db, me);
    await previewOrder(db, me, { payment: "upi_demo" });
    await expect(placeOrder(db, me, old.confirmation_id)).rejects.toBeTruthy();
  });
  it("asks twice above ₹2,000 before the offer, even when the offer brings it below", async () => {
    const me = await newUser(db, { budget: 5000 });
    const [cheap] = await db.select({ id: dishes.id, price: dishes.price }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(restaurants.city, "Bengaluru")).then((all) => all.filter((d) => Array.from({ length: 10 }, (_, i) => d.price * (i + 1)).some((t) => t > 2000 && t <= 2100)));
    await addToCart(db, me, { dishId: cheap!.id, quantity: Array.from({ length: 10 }, (_, i) => i + 1).find((q) => cheap!.price * q > 2000)! });
    const bill = await previewOrder(db, me, { offerCode: "FEAST100" });
    expect(bill.total).toBeLessThanOrEqual(2000);
    expect(bill.requires_second_confirmation).toBe(true);
    await expect(placeOrder(db, me, bill.confirmation_id)).rejects.toMatchObject({ code: "NEEDS_RECONFIRMATION" });
  });
  it("works in the chat, in English and Hinglish", async () => {
    const me = await newUser(db, { diet: "veg", budget: 5000 });
    let id: string | undefined;
    const say = async (text: string) => {
      const events: ChatEvent[] = [];
      id = await chat(db, me, { conversationId: id, text, clientMessageId: randomUUID() }, { providers: [], breaker: createBreaker(), mayUseModel: async () => true }, (e) => void (e.type !== "start" && events.push(e as ChatEvent)));
      const of = <T extends ChatEvent["type"]>(t: T) => events.filter((e): e is Extract<ChatEvent, { type: T }> => e.type === t);
      return { text: of("text").map((e) => e.text).join(" "), bill: of("preview").at(-1)?.preview, choices: of("choices")[0]?.choices.map((c) => c.label), order: of("order")[0]?.order };
    };
    await say("one masala dosa");
    expect((await say("koi offer hai?")).choices).toEqual(["GENIE50", "FEAST100"]);
    expect((await say("apply FREE99")).text).toMatch(/FREE99/);
    expect((await say("Use offer FEAST100")).bill).toBeUndefined();
    expect((await say("make it 4")).bill?.discount).toBe(0);
    expect((await say("apply GENIE50")).bill).toMatchObject({ discount: 50 });
    expect((await say("Remove the offer")).bill?.discount).toBe(0);
    expect((await say("upi se")).bill?.payment).toBe("upi_demo");
    expect((await say("yes")).order).toMatchObject({ payment: "upi_demo", discount: 0 });
  });
});

const SITE = "http://localhost:3000";
let ip = 0;
const req = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new Request(SITE + path, { method, body: body === undefined ? undefined : body instanceof URLSearchParams ? body : JSON.stringify(body), headers: { ...(!(body instanceof URLSearchParams) && { "content-type": "application/json" }), host: "localhost:3000", ...(method !== "GET" && { origin: SITE }), "x-forwarded-for": `10.9.0.${++ip}`, ...headers } });
const BACK = "https://claude.ai/api/mcp/auth_callback";
const verifier = "v".repeat(50);
const challenge = createHash("sha256").update(verifier).digest("base64url");
let n = 0;
async function person() {
  const res = await auth.POST(req("/api/auth/sign-up/email", "POST", { name: "Asha", email: `connect${++n}@example.com`, password: "correct horse" }));
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  await profile.PUT(req("/api/profile", "PUT", { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 400, address: "42 Secret Lane", address_label: "Home" }, { cookie }));
  return cookie;
}
const app = async (redirect = BACK) => (await register.POST(req("/oauth/register", "POST", { client_name: "Claude", redirect_uris: [redirect] }))).json() as Promise<{ client_id: string }>;
async function agree(cookie: string, client_id: string, extra: object = {}) {
  const res = await approve.POST(req("/api/oauth/approve", "POST", { read_only: false, client_id, redirect_uri: BACK, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "abc", resource: `${(await meta()).resource}`, ...extra }, { cookie }));
  return { status: res.status, to: res.ok ? new URL(((await res.json()) as { to: string }).to) : undefined };
}
const meta = async () => (await resource.GET()).json() as Promise<{ resource: string; authorization_servers: string[] }>;
const swap = async (form: Record<string, string>) => {
  const res = await token.POST(req("/oauth/token", "POST", new URLSearchParams(form)));
  return { status: res.status, body: (await res.json()) as { access_token: string; refresh_token: string; error?: string } };
};
const withCode = (client_id: string, code: string, more: object = {}) => swap({ grant_type: "authorization_code", client_id, code, redirect_uri: BACK, code_verifier: verifier, ...more });
const works = async (t: string) => (await mcp.POST(req("/mcp", "POST", {}, { authorization: `Bearer ${t}` }))).status !== 401;

describe("signing in from an assistant", () => {
  it("tells an assistant where to sign in", async () => {
    const refused = await mcp.POST(req("/mcp", "POST", {}));
    expect(refused.status).toBe(401);
    expect(refused.headers.get("www-authenticate")).toMatch(/^Bearer resource_metadata="http.*\/\.well-known\/oauth-protected-resource\/mcp"$/);
    const { resource: url, authorization_servers } = await meta();
    expect(url).toMatch(/\/mcp$/);
    expect(await (await server.GET()).json()).toMatchObject({ issuer: authorization_servers[0], code_challenge_methods_supported: ["S256"] });
  });
  it("connects after a yes, orders with the same rules, and keeps only hashes", async () => {
    const { client_id } = await app();
    const { to } = await agree(await person(), client_id);
    expect([to!.origin + to!.pathname, to!.searchParams.get("state")]).toEqual([BACK, "abc"]);
    const code = to!.searchParams.get("code")!;
    const { body } = await withCode(client_id, code);
    const { client, call } = await mcpClient(mcp.POST, body.access_token);
    expect((await client.listTools()).tools).toHaveLength(10);
    expect((await call("view_cart")).data.saved_addresses).toEqual(["Home"]);
    const saved = JSON.stringify([await db.select().from(oauthCodes), await db.select().from(oauthRefresh)]);
    for (const secret of [code, body.access_token, body.refresh_token]) expect(saved).not.toContain(secret);
  });
  it("lets someone allow looking only", async () => {
    const { client_id } = await app();
    const { to } = await agree(await person(), client_id, { read_only: true });
    const { call } = await mcpClient(mcp.POST, (await withCode(client_id, to!.searchParams.get("code")!)).body.access_token);
    expect((await call("view_cart")).isError).toBe(false);
    await expect(call("add_to_cart", { dish_id: "d001", quantity: 1 })).rejects.toThrow("not found");
  });
  it("refuses a wrong proof, app or address, and ends the connection when a code is used twice", async () => {
    const { client_id } = await app();
    const code = (await agree(await person(), client_id)).to!.searchParams.get("code")!;
    for (const more of [{ code_verifier: "x".repeat(50) }, { client_id: (await app()).client_id }, { redirect_uri: "https://evil.example/cb" }]) expect((await withCode(client_id, code, more)).body.error).toBe("invalid_grant");
    const { body } = await withCode(client_id, code);
    expect(await works(body.access_token)).toBe(true);
    expect((await withCode(client_id, code)).status).toBe(400);
    expect(await works(body.access_token)).toBe(false);
  });
  it("swaps refresh tokens once, and ends the connection when an old one comes back", async () => {
    const { client_id } = await app();
    const first = (await withCode(client_id, (await agree(await person(), client_id)).to!.searchParams.get("code")!)).body;
    const refresh = (refresh_token: string) => swap({ grant_type: "refresh_token", client_id, refresh_token });
    const second = (await refresh(first.refresh_token)).body;
    expect(await works(second.access_token)).toBe(true);
    expect((await refresh(first.refresh_token)).body.error).toBe("invalid_grant");
    expect(await works(second.access_token)).toBe(false);
    expect((await refresh(second.refresh_token)).body.error).toBe("invalid_grant");
  });
  it("keeps apps when a token is copied, and ends all of them with one button", async () => {
    const cookie = await person();
    const { client_id } = await app();
    const { body } = await withCode(client_id, (await agree(cookie, client_id)).to!.searchParams.get("code")!);
    await tokens.POST(req("/api/profile/token", "POST", {}, { cookie }));
    expect(await works(body.access_token)).toBe(true);
    await tokens.DELETE(req("/api/profile/token", "DELETE", undefined, { cookie }));
    expect(await works(body.access_token)).toBe(false);
    expect((await swap({ grant_type: "refresh_token", client_id, refresh_token: body.refresh_token })).status).toBe(400);
  });
  it("gives no code without a signed-in person on our own page, or for a request that does not match", async () => {
    const { client_id } = await app();
    const cookie = await person();
    expect((await agree("", client_id)).status).toBe(401);
    expect((await approve.POST(req("/api/oauth/approve", "POST", { read_only: false, client_id }, { cookie, origin: "https://evil.example" }))).status).toBe(401);
    for (const extra of [{ redirect_uri: "https://evil.example/cb" }, { code_challenge_method: "plain" }, { resource: "https://evil.example/mcp" }, { client_id: "app_none" }]) expect((await agree(cookie, client_id, extra)).status).toBe(400);
  });
  it("lets an app return only to a safe address, on any port of the person's own computer", async () => {
    for (const bad of ["http://evil.example/cb", "javascript:alert(1)", "data:text/html,x", "https://a@b.example/cb"]) expect((await register.POST(req("/oauth/register", "POST", { redirect_uris: [bad] }))).status).toBe(400);
    const { client_id } = await app("http://localhost:1111/callback");
    const cookie = await person();
    expect((await agree(cookie, client_id, { redirect_uri: "http://localhost:2222/callback" })).status).toBe(200);
    expect((await agree(cookie, client_id, { redirect_uri: "http://localhost:2222/other" })).status).toBe(400);
  });
});
