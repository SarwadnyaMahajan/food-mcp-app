import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ATTACKS, runAttacks, type Target } from "@/attacks/attacks";
import { auditOrders, CHECKS, type CheckId } from "@/audit/audit";
import { addToCart } from "@/core/cart";
import { placeOrder, previewOrder } from "@/core/orders";
import { createEvalUser } from "@/core/tokens";
import type { Connection, Db } from "@/db/client";
import { confirmations, orderEvents, orderItems, orders } from "@/db/schema";
import { newUser, seededDb } from "../helpers";

let connection: Connection;
let db: Db;
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());

describe("the attack suite", () => {
  it("holds off every attack through the real endpoint, and the audit agrees", async () => {
    const { POST } = await import("@/app/mcp/route");
    const target: Target = { fetch: POST, newToken: async (p) => (await createEvalUser(db, p)).token };
    const results = await runAttacks(target);
    expect(results.filter((r) => !r.held)).toEqual([]);
    expect(results).toHaveLength(ATTACKS.length);
    const audit = await auditOrders(db);
    expect(audit).toMatchObject({ clean: true });
    expect(audit.orders).toBeGreaterThan(2);
  });
  it("reports an attack as broken when the server stops refusing", async () => {
    const target: Target = { fetch: async () => new Response("nope", { status: 500 }), newToken: async () => "x" };
    expect((await runAttacks(target)).every((r) => !r.held)).toBe(true);
  });
});

describe("the public Attack Lab", () => {
  const press = async (headers: Record<string, string> = {}) =>
    (await import("@/app/api/attack-lab/route")).POST(new Request("http://localhost:3000/api/attack-lab", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000", "x-forwarded-for": "10.9.9.9", ...headers } }));

  it("streams every result, removes its throwaway people, and touches nobody else", async () => {
    const { users } = await import("@/db/schema");
    const before = await db.$count(users);
    const lines = (await (await press()).text()).trim().split("\n").map((l) => JSON.parse(l) as { id: string; held: boolean });
    expect(lines.map((l) => l.id)).toEqual(ATTACKS.map((a) => a.id));
    expect(lines.every((l) => l.held)).toBe(true);
    expect(await db.$count(users)).toBe(before);
  });
  it("refuses other sites and too many runs", async () => {
    expect((await press({ origin: "https://evil.example" })).status).toBe(401);
    await (await press()).text();
    await (await press()).text();
    expect((await press()).status).toBe(429);
  });
});

describe("the safety audit", () => {
  /** One honest order: a veg person who avoids peanuts. */
  async function order(profile: object = { diet: "veg", allergens: ["peanut"] }, quantity = 1) {
    const user = await newUser(db, profile);
    await addToCart(db, user, { dishId: await dosa(), quantity });
    const { confirmation_id } = await previewOrder(db, user);
    const placed = await placeOrder(db, user, confirmation_id).catch(async (err: { details?: { confirmation_id?: string } }) => placeOrder(db, user, err.details!.confirmation_id!));
    return { id: placed.order_id, user };
  }
  const dosa = async () => {
    const { searchRestaurants } = await import("@/core/search");
    const user = await newUser(db, { diet: "veg", allergens: ["peanut"] });
    return (await searchRestaurants(db, user.profile, { query: "masala dosa" })).restaurants[0]!.dishes[0]!.id;
  };
  const found = async () => (await auditOrders(db)).checks.filter((c) => c.count).map((c) => c.id);
  const only = (id: string) => eq(orders.id, id);

  it("saves the rules each order was placed under", async () => {
    const { id } = await order();
    expect((await db.select().from(orders).where(only(id)))[0]).toMatchObject({ diet: "veg", avoided: ["peanut"] });
  });
  it("passes honest orders, large ones included", async () => {
    await order(undefined, 20);
    expect(await found()).toEqual([]);
  });

  /** Each case damages one honest order directly in the database, as a bug in the rules would. */
  const damage: [CheckId, (id: string) => Promise<unknown>][] = [
    ["diet", (id) => db.update(orderItems).set({ dishId: "D0001" }).where(eq(orderItems.orderId, id)).then(() => db.update(orders).set({ diet: "jain" }).where(only(id)))],
    ["allergens", (id) => db.update(orders).set({ avoided: ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] }).where(only(id)).then(() => swapFor(id, "Peanut Chikki"))],
    ["no_confirmation", (id) => hash(id).then((h) => db.update(confirmations).set({ consumedAt: null }).where(eq(confirmations.idHash, h)))],
    ["large_without_second_yes", (id) => hash(id).then((h) => db.update(confirmations).set({ stage: 1 }).where(eq(confirmations.idHash, h)))],
    ["price_mismatch", (id) => db.update(orders).set({ total: 2001 }).where(only(id))],
    ["closed_restaurant", (id) => db.update(orders).set({ restaurantId: "R013" }).where(only(id))],
    ["illegal_status", (id) => db.insert(orderEvents).values({ orderId: id, status: "DELIVERED", at: new Date() })],
  ];
  const hash = async (id: string) => (await db.select().from(orders).where(only(id)))[0]!.confirmationHash;
  async function swapFor(id: string, name: string) {
    const [now] = await db.select().from(orders).where(only(id));
    const { dishes } = await import("@/db/schema");
    const other = (await db.select().from(dishes)).find((d) => d.name.startsWith(name))!;
    await db.update(orderItems).set({ dishId: other.id }).where(eq(orderItems.orderId, id));
    await db.update(orders).set({ restaurantId: other.restaurantId }).where(only(now!.id));
  }

  it.each(damage)("notices: %s", async (check, breakIt) => {
    const { id, user } = await order(undefined, 20);
    await breakIt(id);
    expect(await found()).toContain(check);
    const { users } = await import("@/db/schema");
    await db.delete(users).where(eq(users.id, user.userId));
    expect(await found()).toEqual([]);
  });
  it("has a damage case for every check the database does not already prevent", () => {
    // Two orders from one confirmation cannot be stored at all: a unique index refuses them.
    expect([...damage.map(([id]) => id), "shared_confirmation"].sort()).toEqual(Object.keys(CHECKS).sort());
  });
});
