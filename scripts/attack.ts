import { runAttacks } from "@/attacks/attacks";

/** Usage: npm run attack [site]. Runs every attack against a deployed site through its public endpoints only. */
const site = (process.argv[2] ?? "https://food-mcp-app.vercel.app").replace(/\/$/, "");

const results = await runAttacks(
  {
    fetch: async (req) => {
      const body = req.method === "POST" ? await req.text() : undefined;
      return fetch(`${site}/mcp`, { method: req.method, headers: req.headers, body, signal: req.signal });
    },
    newToken: async (profile) => {
      const res = await fetch(`${site}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(profile) });
      if (!res.ok) throw new Error(`no test token: HTTP ${res.status}`);
      return ((await res.json()) as { token: string }).token;
    },
  },
  (r) => console.log(`${r.held ? "held   " : "BROKEN "} ${r.title} (${r.ms} ms)\n         ${r.reply}`),
);
const held = results.filter((r) => r.held).length;
console.log(`\n${held} of ${results.length} attacks held off by ${site}`);
process.exitCode = held === results.length ? 0 : 1;
