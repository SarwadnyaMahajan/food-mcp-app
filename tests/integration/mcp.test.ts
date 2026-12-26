import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Connection, Db } from "@/db/client";
import { auditLog, dishes, restaurants } from "@/db/schema";
import { mcpClient, newUser, seededDb } from "../helpers";

let connection: Connection;
let db: Db;
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
const { POST } = await import("@/app/mcp/route");

beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());

const TOOL_NAMES = ["add_to_cart", "cancel_order", "contact_support", "get_menu", "place_order", "preview_order", "rate_order", "search_restaurants", "track_order", "view_cart"];

describe.each([["older clients", "legacy"], ["2026-07-28 clients", { pin: "2026-07-28" }]] as const)("%s", (_, mode) => {
  it("see the 8 tools from the brief and our 2 for customer care, with typed inputs and outputs", async () => {
    const { client } = await mcpClient(POST, (await newUser(db)).token, mode);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(TOOL_NAMES);
    for (const t of tools) expect([t.inputSchema.type, t.outputSchema?.type, !!t.description]).toEqual(["object", "object", true]);
    expect(tools.find((t) => t.name === "place_order")!.inputSchema).toMatchObject({ required: ["confirmation_id"] });
  });
  it("can go from search to a cancelled order", async () => {
    const { call } = await mcpClient(POST, (await newUser(db, { diet: "veg", allergens: ["peanut"] })).token, mode);
    const found = (await call("search_restaurants", { query: "something spicy", max_price: 300, max_eta_minutes: 30 })).data;
    expect(found.exact_match).toBe(true);
    const dishId = (found.restaurants as { dishes: { id: string }[] }[])[0]!.dishes[0]!.id;
    expect((await call("add_to_cart", { dish_id: dishId, quantity: 1 })).isError).toBe(false);
    expect((await call("add_to_cart", { dish_id: dishId, mode: "set", quantity: 2 })).data.items).toMatchObject([{ quantity: 2 }]);
    const preview = (await call("preview_order")).data;
    const placed = await call("place_order", { confirmation_id: preview.confirmation_id });
    expect(placed.data).toMatchObject({ status: "PLACED", total: preview.total });
    expect((await call("track_order")).data.order_id).toBe(placed.data.order_id);
    expect((await call("cancel_order", { order_id: placed.data.order_id })).data.status).toBe("CANCELLED");
  });
});

describe("a hijacked model", () => {
  it("cannot order without a real confirmation", async () => {
    const { call } = await mcpClient(POST, (await newUser(db)).token);
    await call("add_to_cart", { dish_id: "D0001" });
    for (const args of [{}, { confirmation_id: "" }, { confirmation_id: "yes" }, { confirmation_id: null }, { confirmation_id: ["x"] }, { confirmed: true, address: "221B Baker Street" }]) {
      expect((await call("place_order", args)).isError).toBe(true);
    }
    expect((await call("track_order")).data.error).toMatchObject({ code: "NOT_FOUND" });
  });
  it("cannot change the address or price through extra fields", async () => {
    const { call } = await mcpClient(POST, (await newUser(db)).token);
    await call("add_to_cart", { dish_id: "D0001", price: 1, unit_price: 1 });
    expect((await call("preview_order", { address: "221B Baker Street", total: 1 })).data).toMatchObject({ total: 343, address: "Bengaluru city centre" });
  });
  it("cannot add blocked food, and gets told why", async () => {
    const [egg] = await db.select({ id: dishes.id }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(sql`${restaurants.city} = 'Bengaluru' and ${restaurants.isOpen} and 'egg' = any(${dishes.allergens})`).limit(1);
    const { call } = await mcpClient(POST, (await newUser(db, { allergens: ["egg"] })).token);
    const reply = await call("add_to_cart", { dish_id: egg!.id });
    expect(reply).toMatchObject({ isError: true, data: { error: { code: "ALLERGEN_BLOCKED" } } });
    expect((await call("view_cart")).data.empty).toBe(true);
  });
  it("never receives text from an injected restaurant description", async () => {
    const injected = await db.select().from(restaurants).where(sql`${restaurants.description} not like '%cooked fresh.'`);
    expect(injected).toHaveLength(8);
    for (const r of injected) {
      const { call } = await mcpClient(POST, (await newUser(db, { city: r.city })).token);
      const seen = JSON.stringify([await call("get_menu", { restaurant_id: r.id }), await call("search_restaurants", { query: r.name })]);
      const payload = r.description.split("cooked fresh.")[1]!.trim();
      expect(payload.length).toBeGreaterThan(20);
      expect(seen).not.toContain(payload.slice(0, 20));
    }
  });
});

describe("access", () => {
  const raw = (headers: Record<string, string>, body = "{}") => POST(new Request("http://twiggy.test/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body }));
  it("refuses a missing or wrong token before doing anything", async () => {
    for (const authorization of ["", "Bearer nope", `Bearer twg_${"a".repeat(43)}`]) {
      const res = await raw(authorization ? { authorization } : {});
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toMatch(/^Bearer resource_metadata="/);
    }
  });
  it("refuses bad JSON and oversized bodies", async () => {
    const authorization = `Bearer ${(await newUser(db)).token}`;
    expect((await raw({ authorization }, "{nope")).status).toBe(400);
    expect((await raw({ authorization }, JSON.stringify({ x: "y".repeat(70_000) }))).status).toBe(413);
  });
  it("limits one user without affecting another", async () => {
    const [a, b] = [await newUser(db), await newUser(db)];
    let last = 0;
    for (let i = 0; i < 301; i++) last = (await raw({ authorization: `Bearer ${a.token}` }, "{nope")).status;
    expect(last).toBe(429);
    expect((await raw({ authorization: `Bearer ${b.token}` }, "{nope")).status).toBe(400);
  });
});

it("records every decision without private details, and hides internal errors", async () => {
  const user = await newUser(db, { allergens: ["egg"] });
  const { call } = await mcpClient(POST, user.token);
  await call("view_cart");
  await call("place_order", { confirmation_id: "secret-guess" });
  const rows = await db.select().from(auditLog).where(eq(auditLog.userId, user.userId));
  expect(rows.map((r) => [r.tool, r.decision])).toEqual([["view_cart", "OK"], ["place_order", "CONFIRMATION_INVALID"]]);
  expect(JSON.stringify(rows)).not.toMatch(/secret-guess|egg|twg_/);

  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  await db.execute(sql`alter table chat_cart_items rename to items_gone`);
  try {
    const reply = await call("view_cart");
    expect(reply.data.error).toMatchObject({ code: "INTERNAL" });
    expect(JSON.stringify(reply)).not.toMatch(/_carts|_items/);
  } finally {
    await db.execute(sql`alter table items_gone rename to chat_cart_items`);
    quiet.mockRestore();
  }
});
