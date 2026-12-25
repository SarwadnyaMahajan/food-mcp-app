import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

/** Times the MCP tools from this computer, five users at once. A light check, not a stress test: the free plans are shared. */
const site = process.argv[2] ?? "https://food-mcp-app.vercel.app";
const USERS = 5;
const ROUNDS = 6;
const times: Record<string, number[]> = {};
const errors: string[] = [];

async function user() {
  const res = await fetch(`${site}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }) });
  const { token } = (await res.json()) as { token: string };
  const client = new Client({ name: "speed", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${site}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}, keep = true) => {
    const started = performance.now();
    const r = await client.callTool({ name, arguments: args });
    if (keep) (times[name] ??= []).push(performance.now() - started);
    if (r.isError) errors.push(`${name}: ${JSON.stringify(r.content).slice(0, 120)}`);
    return r.structuredContent as Record<string, never>;
  };
  await call("view_cart", {}, false); // wakes the server up, so it is not counted
  for (let i = 0; i < ROUNDS; i++) {
    const found = (await call("search_restaurants", { query: "dosa", max_price: 300 })) as unknown as { restaurants: { id: string; dishes: { id: string }[] }[] };
    const place = found.restaurants[0]!;
    await call("get_menu", { restaurant_id: place.id });
    await call("add_to_cart", { dish_id: place.dishes[0]!.id, mode: "set", quantity: 1 });
    const { confirmation_id } = (await call("preview_order")) as unknown as { confirmation_id: string };
    const { order_id } = (await call("place_order", { confirmation_id })) as unknown as { order_id: string };
    await call("track_order", { order_id });
    await call("cancel_order", { order_id });
  }
  await client.close();
}

const at = (xs: number[], p: number) => Math.round([...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(p * xs.length) - 1)]!);
await Promise.all(Array.from({ length: USERS }, user));
const all = Object.values(times).flat();
for (const [name, xs] of [...Object.entries(times), ["all tools", all] as const]) console.log(`${name.padEnd(20)} ${String(xs.length).padStart(4)} calls   p50 ${at(xs, 0.5)} ms   p95 ${at(xs, 0.95)} ms   slowest ${at(xs, 1)} ms`);
console.log(errors.length ? `${errors.length} errors, first: ${errors[0]}` : "no errors");
process.exit(errors.length ? 1 : 0);
