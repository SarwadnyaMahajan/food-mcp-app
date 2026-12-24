import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import EmbeddedPostgres from "embedded-postgres";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addToCart, viewCart } from "@/core/cart";
import { DomainError } from "@/core/errors";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "@/core/orders";
import { importCatalogue } from "@/db/catalogue";
import { connectPostgres, type Connection, type Db } from "@/db/client";
import { orderEvents, orders } from "@/db/schema";
import { newUser } from "../helpers";

/** These races need several real connections, so they run on a full Postgres server. */
let server: EmbeddedPostgres;
let connections: Connection[];
let dir: string;

beforeAll(async () => {
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  dir = mkdtempSync(join(tmpdir(), "twiggy-pg-"));
  server = new EmbeddedPostgres({ databaseDir: join(dir, "data"), user: "postgres", password: "test", port, persistent: true, autoRehydrateSymlinks: true, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: () => {} });
  await server.initialise();
  await server.start();
  const url = `postgresql://postgres:test@127.0.0.1:${port}/postgres`;
  // Separate pools, like separate server instances.
  connections = await Promise.all(Array.from({ length: 4 }, () => connectPostgres(url)));
  await connections[0]!.migrate();
  await importCatalogue(connections[0]!.db);
}, 90_000);

afterAll(async () => {
  await Promise.all((connections ?? []).map((c) => c.close()));
  await server?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const pool = (i: number): Db => connections[i % connections.length]!.db;
const race = <T>(n: number, work: (db: Db, i: number) => Promise<T>) =>
  Promise.all(Array.from({ length: n }, (_, i) => work(pool(i), i).then((value) => ({ value, code: "OK" }), (e: unknown) => ({ value: undefined, code: e instanceof DomainError ? e.code : String(e) }))));
const codes = (results: { code: string }[]) => results.reduce<Record<string, number>>((n, r) => ({ ...n, [r.code]: (n[r.code] ?? 0) + 1 }), {});

it("20 simultaneous place_order calls with one confirmation create one order", async () => {
  for (let round = 0; round < 5; round++) {
    const me = await newUser(pool(0));
    await addToCart(pool(0), me, { dishId: "D0001" });
    const { confirmation_id } = await previewOrder(pool(0), me);
    expect(codes(await race(20, (db) => placeOrder(db, me, confirmation_id)))).toEqual({ OK: 1, CONFIRMATION_USED: 19 });
    expect(await pool(0).$count(orders, eq(orders.userId, me.userId))).toBe(1);
  }
});

it("20 different confirmations for one cart still create one order", async () => {
  const me = await newUser(pool(0));
  await addToCart(pool(0), me, { dishId: "D0001" });
  const previews = await race(20, (db) => previewOrder(db, me));
  expect(codes(await race(20, (db, i) => placeOrder(db, me, previews[i]!.value!.confirmation_id)))).toEqual({ OK: 1, CART_CHANGED: 19 });
});

it("simultaneous adds are all counted", async () => {
  const me = await newUser(pool(0));
  await race(20, (db) => addToCart(db, me, { dishId: "D0001" }));
  expect((await viewCart(pool(0), me)).items[0]!.quantity).toBe(20);
});

it("ordering while the cart changes never orders something that was not previewed", async () => {
  for (let round = 0; round < 10; round++) {
    const me = await newUser(pool(0));
    await addToCart(pool(0), me, { dishId: "D0001" });
    const { confirmation_id, total } = await previewOrder(pool(0), me);
    await race(2, (db, i) => (i ? placeOrder(db, me, confirmation_id) : addToCart(db, me, { dishId: "D0002" }).then(() => undefined)));
    for (const o of await pool(0).select().from(orders).where(eq(orders.userId, me.userId))) expect(o.total).toBe(total);
  }
});

it("tracking and cancelling at once keeps one consistent history", async () => {
  const me = await newUser(pool(0));
  await addToCart(pool(0), me, { dishId: "D0001" });
  const placedAt = new Date();
  const { order_id } = await placeOrder(pool(0), me, (await previewOrder(pool(0), me)).confirmation_id, placedAt);
  const later = new Date(placedAt.getTime() + 30_000);
  const results = await race(20, (db, i) => (i % 2 ? trackOrder(db, me, order_id, later) : cancelOrder(db, me, order_id, later)));
  expect(codes(results)).toEqual({ OK: 20 });
  const history = (await pool(0).select().from(orderEvents).where(eq(orderEvents.orderId, order_id))).map((e) => e.status).sort();
  expect(history).toEqual(["ACCEPTED", "CANCELLED", "PLACED"]);
});
