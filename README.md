# Twiggy Genie

Food ordering that works in our own chat and in any MCP assistant. The AI suggests; code decides.

Live: https://food-mcp-app.vercel.app

> In progress. Accounts, the Genie chat, the MCP server, orders and live tracking work. Evals, voice and group orders come next.

## Run it locally

Needs Node 22 or newer. Everything installs inside this folder. No accounts or keys are needed: without `DATABASE_URL`, the app uses an embedded Postgres in `.local/`. To use Neon instead, copy `.env.example` to `.env` and set it.

```bash
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

All settings are optional and listed in `.env.example`.

Stop the dev server before running a `db:` command, because the embedded database allows one process at a time.

## Get a test token

```bash
curl -X POST https://food-mcp-app.vercel.app/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Send it as `Authorization: Bearer <token>`. Tokens last 7 days.

## The Genie chat

Sign up on the site, save a profile, and ask for food in English or Hinglish. Genie is itself an MCP client of the same `/mcp` tools, so it has no way around the rules below.

```
message -> hide personal details -> code understands it?  yes -> MCP tools
                                                          no  -> AI model -> MCP tools
                                                                 (no model available -> rules)
```

- **Code first.** Yes, no, quantities, swaps, tracking and ordinary requests need no AI call.
- **AI for the rest.** Gemini, then Groq, then OpenRouter, all on free plans. A provider that fails is skipped for a while. With no keys at all, Genie still works from rules.
- **The model cannot order.** It never sees a confirmation id, and `place_order` is not among its tools. Code places an order only when a "yes" follows a preview.
- **The model's words are checked.** Sentences that claim an order was placed, or quote a price no tool returned, are removed.

## Privacy

- The saved diet, allergies, name, email and address are never sent to an AI model.
- Phone numbers, emails, UPI ids, card numbers, Aadhaar, PAN and most addresses typed in chat are hidden before the text reaches a model, the logs or the database.
- This works by pattern, so a person's name or a loosely written address can still get through. Gemini's free plan may use what it receives to improve Google's products.

## Connect an MCP client

The endpoint is `https://food-mcp-app.vercel.app/mcp` (Streamable HTTP). For example, in Claude Code:

```bash
claude mcp add --transport http twiggy https://food-mcp-app.vercel.app/mcp \
  --header "Authorization: Bearer <token>"
```

| Tool | What it does |
|---|---|
| `search_restaurants` | Safe dishes from open restaurants, with near misses when nothing fits |
| `get_menu` | Every dish at one restaurant, with what this user cannot order and why |
| `add_to_cart` | Add, set a quantity, swap or remove |
| `view_cart` | Current cart, total and delivery time |
| `preview_order` | Final check; returns a `confirmation_id` that lasts 10 minutes |
| `place_order` | Needs that `confirmation_id` |
| `track_order` | Status and history |
| `cancel_order` | Until the kitchen starts preparing |

A refused call returns an error `code`, a plain message and a next step.

## What the server guarantees

These rules are in code, so they hold whatever the AI does:

- No dish that breaks the user's diet or contains their allergens. Allergens we have no data on block the dish.
- No order without an unexpired confirmation for exactly that cart, price and address. Each works once.
- A second confirmation above ₹2,000.
- Restaurant descriptions, some of which contain prompt injections, are never sent to a client.

One limit to know: the server can require two confirmations, but it cannot see whether an outside assistant really asked its user.

## Order simulator

There is no real kitchen. After placement, orders reach ACCEPTED at 20 s, PREPARING at 75 s, OUT_FOR_DELIVERY at 150 s and DELIVERED at 240 s.

## Check it

```bash
npm run check   # types, lint, and every test
```

Tests use the official dataset on an embedded Postgres. Race conditions run against a full Postgres server that npm installs inside this folder.

## How delivery time is estimated

Longest preparation time in the order, plus straight-line distance at 25 km/h, rounded up.
