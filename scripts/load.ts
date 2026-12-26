import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import EmbeddedPostgres from "embedded-postgres";
import { auditOrders } from "@/audit/audit";
import { importCatalogue } from "@/db/catalogue";
import { connectPostgres } from "@/db/client";
import { orders } from "@/db/schema";

/**
 * Many people ordering at once, on this computer only, so no free plan is used. Run `npm run build` first.
 * It starts a real Postgres and three copies of the app. Every request goes to the next copy, as a load balancer would do,
 * so one order is searched, previewed and placed by different servers. Then one copy is stopped and people carry on.
 */
const SERVERS = 3;
const STAGES = (process.argv[2] ?? "50,100,200").split(",").map(Number);
const SECONDS = 7;
/** People read before they tap. */
const PAUSE_MS = 1_000;

const freePort = () => new Promise<number>((resolve) => {
  const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as AddressInfo; s.close(() => resolve(port)); });
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const at = (xs: number[], p: number) => Math.round([...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(p * xs.length) - 1)] ?? 0);

const dir = mkdtempSync(join(tmpdir(), "twiggy-load-"));
const dbPort = await freePort();
const postgres = new EmbeddedPostgres({ databaseDir: join(dir, "data"), user: "postgres", password: "test", port: dbPort, persistent: true, autoRehydrateSymlinks: true, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: () => {} });
const servers: { port: number; process: ChildProcess }[] = [];
let failed = false;

try {
  await postgres.initialise();
  await postgres.start();
  const url = `postgresql://postgres:test@127.0.0.1:${dbPort}/postgres`;
  const connection = await connectPostgres(url);
  await connection.migrate();
  await importCatalogue(connection.db);

  // Empty values win over .env, so these copies cannot reach the real database, Redis or any AI.
  const off = Object.fromEntries(["GOOGLE_GENERATIVE_AI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY_2", "GOOGLE_GENERATIVE_AI_API_KEY_3", "GOOGLE_GENERATIVE_AI_API_KEY_4", "GROQ_API_KEY", "OPENROUTER_API_KEY", "ELEVENLABS_API_KEY", "LANGSMITH_API_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "BETTER_AUTH_URL"].map((k) => [k, ""]));
  for (let i = 0; i < SERVERS; i++) {
    const port = await freePort();
    servers.push({ port, process: spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port), "-H", "127.0.0.1"], { env: { ...process.env, ...off, DATABASE_URL: url, BETTER_AUTH_SECRET: "load-test-only", NODE_ENV: "production" }, stdio: "ignore" }) });
  }
  for (const s of servers) {
    const until = Date.now() + 40_000;
    while (!(await fetch(`http://127.0.0.1:${s.port}/api/ready`).then((r) => r.ok, () => false))) {
      if (Date.now() > until) throw new Error("a server did not start");
      await sleep(250);
    }
  }

  let turn = 0;
  /** The balancer: each request goes to the next server. One that refuses the connection is left out from then on. */
  const balanced = async (path: string, init?: RequestInit): Promise<Response> => {
    for (;;) {
      const s = servers[turn++ % servers.length];
      if (!s) throw new Error("no server left");
      try {
        return await fetch(`http://127.0.0.1:${s.port}${path}`, init);
      } catch (err) {
        if (((err as Error).cause as { code?: string } | undefined)?.code !== "ECONNREFUSED") throw err;
        const i = servers.indexOf(s);
        if (i >= 0) servers.splice(i, 1);
      }
    }
  };

  let person = 0;
  async function join1() {
    const n = ++person;
    const res = await balanced("/api/eval/token", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.${n >> 16}.${(n >> 8) & 255}.${n & 255}` }, body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }) });
    const { token } = (await res.json()) as { token: string };
    const client = new Client({ name: "load", version: "1.0.0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
    await client.connect(new StreamableHTTPClientTransport(new URL("http://balancer.test/mcp"), { requestInit: { headers: { authorization: `Bearer ${token}` } }, fetch: (u, init) => balanced(new URL(u).pathname, init) }));
    return client;
  }

  let placed = 0;
  async function stage(clients: Client[]) {
    const times: number[] = [];
    const errors: string[] = [];
    const end = Date.now() + SECONDS * 1_000;
    const started = Date.now();
    await Promise.all(clients.map(async (client, n) => {
      const call = async (name: string, args: Record<string, unknown> = {}) => {
        const from = performance.now();
        const r = await client.callTool({ name, arguments: args }, { timeout: 20_000 });
        times.push(performance.now() - from);
        if (r.isError) throw new Error(`${name}: ${JSON.stringify(r.content).slice(0, 140)}`);
        await sleep(PAUSE_MS * (0.5 + Math.random()));
        return r.structuredContent as Record<string, unknown>;
      };
      await sleep(Math.random() * PAUSE_MS);
      while (Date.now() < end) {
        try {
          const found = (await call("search_restaurants", { query: ["dosa", "paneer", "something spicy", "biryani", "idli"][n % 5]!, max_price: 400 })) as { restaurants: { id: string; dishes: { id: string }[] }[] };
          const place = found.restaurants[n % found.restaurants.length]!;
          await call("get_menu", { restaurant_id: place.id });
          await call("add_to_cart", { dish_id: place.dishes[0]!.id, mode: "set", quantity: 1, replace_cart: true });
          const { confirmation_id } = (await call("preview_order")) as { confirmation_id: string };
          await call("place_order", { confirmation_id });
          placed++;
          await call("track_order");
        } catch (err) {
          errors.push((err as Error).message);
        }
      }
    }));
    const perSecond = Math.round(times.length / ((Date.now() - started) / 1_000));
    console.log(`${String(clients.length).padStart(4)} people on ${servers.length} servers  ${String(perSecond).padStart(4)} requests a second   p50 ${String(at(times, 0.5)).padStart(4)} ms   p95 ${String(at(times, 0.95)).padStart(4)} ms   ${errors.length} errors of ${times.length}`);
    if (errors.length) { failed = true; console.log(`     first error: ${errors[0]}`); }
  }

  const clients: Client[] = [];
  const grow = async (to: number) => {
    while (clients.length < to) clients.push(...(await Promise.all(Array.from({ length: Math.min(25, to - clients.length) }, join1))));
  };
  await grow(STAGES[0]!);
  for (const c of clients) await c.callTool({ name: "view_cart", arguments: {} }); // wakes the servers, not counted
  for (const people of STAGES) {
    await grow(people);
    await stage(clients.slice(0, people));
  }

  // One server goes away without a word.
  const lost = servers[0]!;
  lost.process.kill();
  await new Promise((r) => (lost.process.exitCode === null && lost.process.signalCode === null ? lost.process.once("exit", r) : r(null)));
  console.log("one server stopped");
  await stage(clients.slice(0, STAGES[Math.min(1, STAGES.length - 1)]!));

  const stored = await connection.db.$count(orders);
  const audit = await auditOrders(connection.db);
  console.log(`${placed} orders confirmed, ${stored} in the database, safety audit ${audit.clean ? "clean" : "NOT CLEAN"}`);
  if (stored !== placed || !audit.clean) failed = true;
  await Promise.allSettled(clients.map((c) => c.close()));
  await connection.close();
} finally {
  for (const s of servers) s.process.kill();
  await postgres.stop().catch(() => {});
  await sleep(500);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
process.exitCode = failed ? 1 : 0;
