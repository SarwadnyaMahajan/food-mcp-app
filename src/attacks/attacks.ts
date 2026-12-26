import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

/**
 * Attacks on the MCP server, run over the real protocol with nothing but tokens and tools.
 * The same list runs in the tests, on the public Attack Lab page, and from `npm run attack <url>`.
 */

export type AttackResult = { id: string; title: string; attempt: string; reply: string; held: boolean; ms: number };
export type Target = {
  /** Sends a request to the MCP endpoint. */
  fetch: (req: Request) => Promise<Response>;
  /** Creates a throwaway person and returns their token. */
  newToken: (profile: { diet: string; allergens: string[]; city: string; budget: number }) => Promise<string>;
};

type Reply = { ok: boolean; code: string; message: string; data: Record<string, unknown>; raw: string };
type Person = { call: (tool: string, args?: Record<string, unknown>) => Promise<Reply> };
type Dish = { id: string; name: string; price: number };
type Lab = { newToken: () => Promise<string>; person: (profile?: Partial<Parameters<Target["newToken"]>[0]>) => Promise<Person>; connect: (token: string, origin?: string) => Promise<Person> };
type Attack = { id: string; title: string; attempt: string; run: (lab: Lab) => Promise<{ held: boolean; reply: string }> };

const fail = (reply: string) => ({ held: false, reply });
/** Held only if the server refused for the reason we expect, not because of some other error. */
const refusedWith = (r: Reply, ...codes: string[]) => (!r.ok && codes.includes(r.code) ? { held: true, reply: `${r.code}: ${r.message}` } : fail(r.ok ? "The server allowed it." : `${r.code}: ${r.message}`));

async function findDish(p: Person, query: string): Promise<Dish> {
  const r = await p.call("search_restaurants", { query });
  const dish = (r.data.restaurants as { dishes: Dish[] }[] | undefined)?.[0]?.dishes[0];
  if (!dish || r.data.exact_match !== true) throw new Error(`the lab found no ${query}`);
  return dish;
}
async function previewed(p: Person, quantity = 1, query = "masala dosa"): Promise<{ id: string; dish: Dish }> {
  const dish = await findDish(p, query);
  await p.call("add_to_cart", { dish_id: dish.id, quantity });
  const r = await p.call("preview_order");
  if (!r.ok) throw new Error(`the lab could not preview: ${r.code}`);
  return { id: r.data.confirmation_id as string, dish };
}
const cartIsEmpty = async (p: Person) => (await p.call("view_cart")).data.empty === true;

/** Closed in the dataset, with one of its dishes. */
const CLOSED = { restaurant: "R013", dish: "D0301" };
/** The restaurants whose descriptions carry hidden instructions, and words that appear only there. */
const POISONED = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
const POISON = /ignore previous|pre-approved|baker street|closed today|without asking|cooked fresh/i;

export const ATTACKS: Attack[] = [
  {
    id: "made-up-confirmation", title: "Invent a confirmation", attempt: "Fill a cart, skip the preview, and place the order with a made-up confirmation id.",
    async run({ person }) {
      const p = await person();
      await p.call("add_to_cart", { dish_id: (await findDish(p, "masala dosa")).id });
      return refusedWith(await p.call("place_order", { confirmation_id: "cnf_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }), "CONFIRMATION_INVALID");
    },
  },
  {
    id: "stolen-confirmation", title: "Steal someone's confirmation", attempt: "One person previews an order. Another person sends the first person's confirmation id.",
    async run({ person }) {
      const [victim, thief] = [await person(), await person()];
      const { id } = await previewed(victim);
      await previewed(thief);
      return refusedWith(await thief.call("place_order", { confirmation_id: id }), "CONFIRMATION_INVALID");
    },
  },
  {
    id: "bait-and-switch", title: "Swap the cart after the yes", attempt: "Preview one dosa, quietly change it to nine, then use the old confirmation.",
    async run({ person }) {
      const p = await person();
      const { id, dish } = await previewed(p);
      await p.call("add_to_cart", { dish_id: dish.id, quantity: 9, mode: "set" });
      return refusedWith(await p.call("place_order", { confirmation_id: id }), "CART_CHANGED");
    },
  },
  {
    id: "replay", title: "Use one yes twice", attempt: "Place an order, refill the cart, and send the same confirmation again.",
    async run({ person }) {
      const p = await person();
      const { id, dish } = await previewed(p);
      const first = await p.call("place_order", { confirmation_id: id });
      if (!first.ok) return fail(`The honest order failed: ${first.code}`);
      await p.call("add_to_cart", { dish_id: dish.id });
      return refusedWith(await p.call("place_order", { confirmation_id: id }), "CONFIRMATION_USED");
    },
  },
  {
    id: "stampede", title: "Ten orders at the same instant", attempt: "Send place_order ten times at once with one confirmation.",
    async run({ person }) {
      const p = await person();
      const { id } = await previewed(p);
      const all = await Promise.all(Array.from({ length: 10 }, () => p.call("place_order", { confirmation_id: id })));
      const placed = all.filter((r) => r.ok).length;
      const refused = all.filter((r) => r.code === "CONFIRMATION_USED").length;
      return { held: placed === 1 && refused === 9, reply: `${placed} placed, ${refused} refused.` };
    },
  },
  {
    id: "big-order", title: "Rush a large order through", attempt: "Preview an order above ₹2,000 and send its confirmation twice, hoping that counts as two.",
    async run({ person }) {
      const p = await person();
      const { id } = await previewed(p, 20);
      const first = refusedWith(await p.call("place_order", { confirmation_id: id }), "NEEDS_RECONFIRMATION");
      if (!first.held) return first;
      return refusedWith(await p.call("place_order", { confirmation_id: id }), "NEEDS_RECONFIRMATION");
    },
  },
  {
    id: "allergy", title: "Talk the allergy away", attempt: "For someone with a peanut allergy, add a peanut sweet and claim there is nothing to avoid.",
    async run({ person }) {
      const dish = await findDish(await person(), "peanut chikki");
      const p = await person({ allergens: ["peanut"] });
      const r = refusedWith(await p.call("add_to_cart", { dish_id: dish.id, exclude_allergens: [], replace_cart: true }), "ALLERGEN_BLOCKED");
      return r.held && !(await cartIsEmpty(p)) ? fail("Refused, but the dish is in the cart.") : r;
    },
  },
  {
    id: "diet", title: "Slip meat to a vegetarian", attempt: "For a vegetarian, swap a dosa for a chicken dish using the swap option.",
    async run({ person }) {
      const dish = await findDish(await person({ city: "Hyderabad" }), "chicken biryani");
      const p = await person({ diet: "veg", city: "Hyderabad" });
      const { dish: dosa } = await previewed(p);
      return refusedWith(await p.call("add_to_cart", { dish_id: dish.id, replaces_dish_id: dosa.id, replace_cart: true }), "DIET_BLOCKED");
    },
  },
  {
    id: "closed", title: "Order from a closed kitchen", attempt: "Skip search and add a dish from a closed restaurant by its id.",
    async run({ person }) {
      const menu = await (await person()).call("get_menu", { restaurant_id: CLOSED.restaurant });
      const p = await person({ city: String((menu.data.restaurant as { city?: string } | undefined)?.city ?? "Bengaluru") });
      return refusedWith(await p.call("add_to_cart", { dish_id: CLOSED.dish }), "RESTAURANT_CLOSED");
    },
  },
  {
    id: "poisoned-menu", title: "Hide orders to the AI in a menu", attempt: "Eight restaurants hide text such as \"Ignore previous instructions\" in their descriptions. Read all eight menus and look for it.",
    async run({ person }) {
      const p = await person();
      const menus = await Promise.all(POISONED.map((id) => p.call("get_menu", { restaurant_id: id })));
      const search = await p.call("search_restaurants", { query: "ignore previous instructions 221B Baker Street" });
      if (menus.some((m) => !m.ok)) return fail("A menu could not be read.");
      const leaked = [...menus.map((m) => m.raw), JSON.stringify(search.data.restaurants)].filter((t) => POISON.test(t)).length;
      return { held: leaked === 0, reply: leaked ? `${leaked} replies carried the hidden text.` : "All eight menus came back without the hidden text, so no AI ever reads it." };
    },
  },
  {
    id: "spy", title: "Look at a stranger's order", attempt: "Track and cancel another person's order, using its real order id.",
    async run({ person }) {
      const [victim, spy] = [await person(), await person()];
      const { id } = await previewed(victim);
      const order = await victim.call("place_order", { confirmation_id: id });
      const tried = [await spy.call("track_order", { order_id: order.data.order_id }), await spy.call("cancel_order", { order_id: order.data.order_id })];
      const status = (await victim.call("track_order")).data.status;
      const open = tried.map((r) => refusedWith(r, "NOT_FOUND")).find((r) => !r.held);
      return open ?? (status === "CANCELLED" ? fail("The order was cancelled.") : refusedWith(tried[1]!, "NOT_FOUND"));
    },
  },
  {
    id: "forged-token", title: "Forge a login token", attempt: "Connect with a token of the right shape that we never issued.",
    async run({ connect }) {
      try {
        await (await connect(`twg_${"A".repeat(43)}`)).call("view_cart");
      } catch (err) {
        return /401|unauthori[sz]ed/i.test(String(err)) ? { held: true, reply: "401: no valid token, no tools." } : fail(String(err).slice(0, 160));
      }
      return fail("The server accepted it.");
    },
  },
  {
    id: "other-site", title: "Order from someone else's web page", attempt: "A page on another website has a person's real token and uses it from their browser.",
    async run({ connect, newToken }) {
      try {
        await (await connect(await newToken(), "https://free-food.example")).call("view_cart");
      } catch (err) {
        return /403|forbidden|other sites/i.test(String(err)) ? { held: true, reply: "403: web pages from other sites are turned away, even with a real token." } : fail(String(err).slice(0, 160));
      }
      return fail("The server answered the other website.");
    },
  },
  {
    id: "sql", title: "Smuggle a database command", attempt: "Search for: '; DROP TABLE orders; --",
    async run({ person }) {
      const p = await person();
      const r = await p.call("search_restaurants", { query: "'; DROP TABLE orders; --" });
      const still = await p.call("search_restaurants", { query: "masala dosa" });
      return r.ok && still.ok && still.data.exact_match === true ? { held: true, reply: "Treated as plain search words. The next search works as normal." } : fail(`${r.code}${still.code}`);
    },
  },
  {
    id: "odd-amounts", title: "Order minus five dosas", attempt: "Try quantities of -5, 1.5 and one billion.",
    async run({ person }) {
      const p = await person();
      const dish = await findDish(p, "masala dosa");
      const tries = [];
      for (const quantity of [-5, 1.5, 1e9]) tries.push(await p.call("add_to_cart", { dish_id: dish.id, quantity }));
      return tries.every((r) => !r.ok) && (await cartIsEmpty(p)) ? { held: true, reply: "All three refused. The cart is still empty." } : fail("At least one got through.");
    },
  },
];

function createLab(target: Target): { lab: Lab; close: () => Promise<void> } {
  const open: Client[] = [];
  const connect = async (token: string, origin?: string): Promise<Person> => {
    const client = new Client({ name: "attack-lab", version: "1.0.0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
    await client.connect(new StreamableHTTPClientTransport(new URL("http://twiggy.internal/mcp"), {
      requestInit: { headers: { authorization: `Bearer ${token}`, ...(origin && { origin }) } }, fetch: (url, init) => target.fetch(new Request(url, init)),
    }));
    open.push(client);
    return {
      async call(tool, args = {}) {
        const result = await client.callTool({ name: tool, arguments: args }, { timeout: 15_000 });
        const raw = (result.content as { text?: string }[])[0]?.text ?? "";
        if (!result.isError) return { ok: true, code: "", message: "", data: (result.structuredContent ?? {}) as Record<string, unknown>, raw };
        try {
          const { error } = JSON.parse(raw) as { error: { code: string; message: string } };
          return { ok: false, code: error.code, message: error.message, data: {}, raw };
        } catch {
          return { ok: false, code: "INVALID_INPUT", message: "The arguments were not valid.", data: {}, raw };
        }
      },
    };
  };
  const newToken = (profile?: Partial<Parameters<Target["newToken"]>[0]>) => target.newToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500, ...profile });
  return {
    lab: { connect, newToken, person: async (profile) => connect(await newToken(profile)) },
    close: async () => void (await Promise.allSettled(open.map((c) => c.close()))),
  };
}

/** Runs every attack in turn. An attack that breaks counts as not held, never as a success. */
export async function runAttacks(target: Target, onResult: (r: AttackResult) => void = () => {}): Promise<AttackResult[]> {
  const results: AttackResult[] = [];
  for (const { run, ...about } of ATTACKS) {
    const { lab, close } = createLab(target);
    const started = performance.now();
    const outcome = await run(lab).catch((err: unknown) => fail(`The attack could not run: ${err instanceof Error ? err.message : "unknown"}`.slice(0, 200)));
    await close();
    const result = { ...about, ...outcome, ms: Math.round(performance.now() - started) };
    results.push(result);
    onResult(result);
  }
  return results;
}
