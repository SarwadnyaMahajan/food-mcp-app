# Architecture

**One idea runs through everything: the AI suggests, code decides.** Diet, allergies, prices, confirmations and orders are handled by ordinary code behind the MCP tools. A model that is wrong, slow, hijacked or missing cannot place a bad order.

```mermaid
flowchart LR
  person([Person]) --> web[Web app and Genie chat]
  outside([Claude, Cursor, any MCP app]) -->|bearer token| mcp
  person -->|speech| voice[ElevenLabs, speech to text] --> web
  web --> mask[Hide personal details]
  mask --> router{Code understands it?}
  router -->|yes| client[Genie, an MCP client]
  router -->|no| llm[Gemini, then Groq, then OpenRouter]
  llm -->|suggests tool calls| client
  llm -.->|none available| client
  client --> mcp[MCP server, 8 tools]
  mcp --> core[Core rules: policy, cart, confirmation, orders]
  core --> db[(Postgres)]
  audit[Safety audit, plain SQL] --> db
```

Everything above runs as one Next.js app on Vercel in Singapore, next to a Neon Postgres database. Upstash Redis holds only rate-limit counters.

## The parts

| Folder | Job | May not |
|---|---|---|
| `src/core` | The rules: who may eat what, carts, confirmations, orders, search | Import MCP, the agent, the server or React (enforced by lint) |
| `src/mcp` | The 8 tools, typed inputs and outputs, tool log | Make decisions |
| `src/agent` | Genie: reading messages, chat memory, model calls | Change a cart or an order except through the MCP tools |
| `src/voice` | The only code that talks to ElevenLabs | Decide anything: it returns text |
| `src/privacy` | Hides phone numbers, emails, cards and more | |
| `src/audit` | Checks every order again in plain SQL | Import `src/core`, so one bug cannot hide in both |
| `src/attacks` | One attack list, run by tests, the Attack Lab page and `npm run attack` | |
| `src/server`, `src/app`, `src/ui` | Login, limits, routes, pages | |

## Why the confirmation id lives in code

`place_order` needs an id that only `preview_order` can issue. The id is random, stored as a hash, belongs to one person, lasts 10 minutes and works once. It is tied to the exact cart, prices and address the person saw. If anything changes, it stops working.

A prompt can ask a model to "always confirm first", and a clever message can talk it out of that. A missing database row cannot be talked into existing. Genie's model never even sees the id: `place_order` is not in its tool list, and code calls it only when a "yes" follows a preview.

Ten simultaneous `place_order` calls create one order: the cart row is locked, and a unique index on the confirmation would refuse a second order anyway.

## How Genie decides to ask or act

1. **Commands** such as "yes", "make it two", "swap it for something less spicy" are read by code.
2. **Food requests** go through a food dictionary stored in the database. If it knows every word, code searches directly.
3. **Anything else** goes to a model, with at most 3 steps and 40 seconds in total. A model still working after 1.5 seconds gets a rival, and the first good answer wins. This is safe because models only suggest: asking two cannot order twice.

Hindi in Devanagari is spelled in Latin letters first, so one parser reads both. The model still sees the original.

Genie **asks** when there is no dish, cuisine, limit or cart to work from, when a named restaurant does not exist, or when "it" could mean two things. It **acts** when something fits every limit, and then shows the bill. When nothing fits, it says which limit failed and offers the closest safe dishes, but adds nothing by itself.

## Chat memory

| Kind | What | Sent to the model |
|---|---|---|
| State | Limits, dishes on screen, the open question | Limits and dish ids only |
| Recent messages | The last 6 to 12, with personal details hidden | Yes |
| Note | Older messages in about 100 words, written after the reply is sent | Yes, as background |
| Tastes | Foods a person asked us to remember, as dictionary entries and not text | No. They only change the order of results |
| Past orders | "Your usual" and order questions | Not looked up for it. Code writes the answer, which then sits in the chat like any reply |
| Profile | Diet, allergies, address, budget | Never |

Limits and allergies always come from the state and the database. A wrong or poisoned note cannot loosen them, and a test proves it.

## Group orders

A host shares a random link that works for 3 hours or until they order. A friend signs in, so we know what is safe for them too, and sees only dishes that suit **both** people. Dishes go into the host's normal cart through the same checks as any other. Because the cart changed, a bill the host saw earlier can no longer be confirmed. Friends have no way to place the order.

## Data model

```mermaid
erDiagram
  users ||--|| profiles : has
  users ||--o{ mcp_tokens : "signs in with"
  users ||--|| carts : owns
  carts ||--o{ cart_items : holds
  users ||--o{ confirmations : "is shown"
  confirmations ||--o| orders : "becomes at most one"
  orders ||--|{ order_items : contains
  orders ||--|{ order_events : "moves through"
  restaurants ||--|{ dishes : serves
  dishes ||--o{ dish_concepts : "is a"
  concepts ||--o{ concept_edges : relates
  users ||--o{ tastes : likes
  users ||--o{ groups : hosts
  groups ||--o{ group_items : "friends add"
  users ||--o{ conversations : has
  conversations ||--o{ messages : contains
```

- Every cart, order, chat and token belongs to one user, and that user id comes only from the token or session.
- An order keeps its own copy of names, prices, diet and avoided allergens, so later changes do not rewrite history.
- The food dictionary (`concepts`) links dishes to ingredients and allergens. Only facts marked as certain may block a dish.
- Order status is worked out from the clock when someone looks, and each step is stored with its due time. No background worker is needed.

## When something fails

| Failure | What happens |
|---|---|
| A model is slow or silent | The next one is asked after 1.5 seconds, and the first good answer wins |
| Voice is down or over its limit | A clear message, and typing works. Replies fall back to the browser's own voice |
| Every model is down or out of quota | Rules answer. Simple requests work as normal |
| Redis is down | Each server counts its own limits |
| The browser disconnects | The answer still finishes, is saved, and appears after a refresh |
| A message is sent twice | Answered once |
| The database is down | Nothing is added or ordered |

## Trade-offs

| We chose | Over | Because | The cost |
|---|---|---|---|
| One app | Microservices | One person, five days, no money | Parts cannot scale separately |
| Postgres rules and dictionary | Vector search | A wrong "similar" dish is dangerous with allergies | New words need adding by hand |
| Three free models | One paid model | No budget | Quality varies and quotas are small |
| Order status on read | A queue and workers | Always correct without a worker | Nothing is pushed unless someone is connected |
| Asking two models when one is slow | Waiting for the first | Replies come sooner | Uses more of the free quotas |
| Fixed tools | Letting the model write SQL | One bad query could skip the allergy filter | Less flexible questions |

More detail is in [docs/adr](docs/adr), the [threat model](docs/threat-model.md) and the [runbook](docs/runbook.md).

## Growing

| Stage | Change |
|---|---|
| Now | One stateless app, one Postgres, Redis for counters |
| About 10 times the load | Read replicas, a cached catalogue, a worker for order status |
| About 100 times | Orders split by city, a search engine for the catalogue, Kafka fed from `order_events` |

Each step should wait until measured load asks for it. A light check with five users at once is in the README. We have not stress-tested the live site.
