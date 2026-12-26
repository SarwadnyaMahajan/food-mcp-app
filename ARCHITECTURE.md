# Architecture

**One idea runs through everything: the AI suggests, code decides.** Diet, allergies, prices, confirmations and orders are handled by ordinary code behind the MCP tools. A model that is wrong, slow, hijacked or missing cannot place a bad order.

```mermaid
flowchart LR
  person([Person]) --> web[Web app and Genie chat]
  outside([Claude, Cursor, any MCP app]) -->|sign-in or token| mcp
  person -->|speech| voice[ElevenLabs, speech to text] --> web
  web --> mask[Hide personal details]
  mask --> router{Code understands it?}
  router -->|yes| client[Genie, an MCP client]
  router -->|no| llm[Gemini, then Groq, then OpenRouter]
  llm -->|suggests tool calls| client
  llm -.->|none available| client
  client --> mcp[MCP server, 8 tools and 2 for care]
  mcp --> core[Core rules: policy, cart, confirmation, orders]
  core --> db[(Postgres)]
  audit[Safety audit, plain SQL] --> db
```

Everything above runs as one Next.js app on Vercel in Singapore, next to a Neon Postgres database. Upstash Redis holds only short-lived numbers: rate limits, the waiting line for the AI, which services are down, and the off switches.

## The parts

| Folder | Job | May not |
|---|---|---|
| `src/core` | The rules: who may eat what, carts, confirmations, orders, search | Import MCP, the agent, the server or React (enforced by lint) |
| `src/mcp` | The 8 tools of the brief and 2 for customer care, typed inputs and outputs, tool log | Make decisions |
| `src/agent` | Genie: reading messages, chat memory, model calls | Change a cart or an order except through the MCP tools |
| `src/voice` | The only code that talks to ElevenLabs | Decide anything: it returns text |
| `src/privacy` | Hides phone numbers, emails, cards and more | |
| `src/audit` | Checks every order again in plain SQL | Import `src/core`, so one bug cannot hide in both |
| `src/attacks` | One attack list, run by tests, the Attack Lab page and `npm run attack` | |
| `src/server` | Login, limits, the waiting line, circuit breakers, off switches, traces for LangSmith | |
| `src/app`, `src/ui` | Routes, pages | |

## Why the confirmation id lives in code

`place_order` needs an id that only `preview_order` can issue. The id is random, stored as a hash, belongs to one person, lasts 10 minutes and works once. It is tied to the exact cart, prices and address the person saw. If anything changes, it stops working.

A prompt can ask a model to "always confirm first", and a clever message can talk it out of that. A missing database row cannot be talked into existing. Genie's model never even sees the id: `place_order` is not in its tool list, and code calls it only when a "yes" follows a preview.

Ten simultaneous `place_order` calls create one order: the cart row is locked, and a unique index on the confirmation would refuse a second order anyway.

## How Genie decides to ask or act

1. **Commands** such as "yes, please place it", "make it two", "swap it for something less spicy" are read by code.
2. **Food requests** go through a food dictionary stored in the database. If it knows every word, code searches directly.
3. **Anything else** goes to a model, with at most 3 steps and 40 seconds in total. A model still working after 1.5 seconds gets a rival, and the first good answer wins. This is safe because models only suggest: asking two cannot order twice.

Hindi in Devanagari is spelled in Latin letters first, so one parser reads both. The model still sees the original.

Genie **asks** when there is no dish, cuisine, limit or cart to work from, when a named restaurant does not exist, or when "it" could mean two things. It **acts** when something fits every limit, and then shows the bill. When nothing fits, it says which limit failed and offers the closest safe dishes, but adds nothing by itself.

## Guardrails around the AI

```mermaid
flowchart LR
  message([Message]) --> mask[Hide personal details] --> sick{Emergency?}
  sick -->|yes| help[Call 112]
  sick -->|no| code{Code understands it?}
  code -->|yes| rules[Code answers]
  code -->|no| steer{Steering the AI, or not about food?}
  steer -->|yes| rules
  steer -->|no| ai[AI suggests] --> tools[MCP tools check everything] --> words[Unsafe sentences removed] --> reply([Reply])
```

The checks before and after the AI are extra layers and will miss things. The tools in the middle are the real protection: they hold even when the AI does whatever an attacker wants, and a test with every release proves it.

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

A host shares a random link that works for 3 hours or until they order. A friend signs in, so we know what is safe for them too, and sees only dishes that suit **both** people. The link belongs to the chat it was started in. Dishes go into that chat's normal cart through the same checks as any other. Because the cart changed, a bill the host saw earlier can no longer be confirmed. Friends have no way to place the order.

## Data model

```mermaid
erDiagram
  users ||--|| profiles : has
  orders ||--o| feedback : "is rated with"
  orders |o--o{ tickets : "has problems in"
  users ||--o{ mcp_tokens : "signs in with"
  users ||--o{ oauth_refresh : "stays connected with"
  oauth_clients ||--o{ oauth_refresh : "is connected by"
  users ||--o{ chat_carts : owns
  users ||--o{ addresses : saves
  addresses |o--o{ chat_carts : "is chosen for"
  conversations |o--o| chat_carts : "has its own"
  chat_carts ||--o{ chat_cart_items : holds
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
- One function, `forThisCart`, decides whose rules and which city a request follows: the profile, the chosen address and the family cards on the cart. Search, menus, cart, bill and order all use its result, so none of them can forget a card.
- Times are read in code and mean Indian time. An order for later keeps its arrival time, and the bill, the yes and the order must agree on it.
- Each chat has its own cart, and outside assistants share one more, because they have no chat with us. The browser names the chat, and the server checks that it belongs to the signed-in person. The MCP tools have no such setting, so a model cannot reach another cart. The older `carts` and `cart_items` tables are unused and stay for one release, so that a rollback works.
- The main address is in the profile, and others are in `addresses`. A cart remembers its own choice and the chef's note. Changing either cancels an open confirmation. Search, delivery area and times follow the chosen address.
- An order keeps its own copy of names, prices, diet and avoided allergens, so later changes do not rewrite history.
- The food dictionary (`concepts`) links dishes to ingredients and allergens. Only facts marked as certain may block a dish.
- Order status is worked out from the clock when someone looks, and each step is stored with its due time. No background worker is needed.

## Many people at once

```mermaid
flowchart LR
  people([Many people]) --> balance[Vercel spreads requests] --> a[Server] & b[Server] & c[Server]
  a & b & c --> limits{Limits per person} --> rules[Code answers most messages]
  limits --> line[Waiting line for the AI, 4 at a time]
  line --> breaker{Circuit breaker} --> ai[Four free models]
  line -->|line full, or 8 seconds passed| rules
  a & b & c <--> redis[(Redis: shared numbers)]
  rules --> pg[(Postgres)]
```

| Concern | What we do |
|---|---|
| **Load balancing** | Vercel spreads requests and adds servers. This is safe because a server remembers nothing it needs: carts, chats and logins are in Postgres, and every MCP request carries its own login. One order can be searched, previewed and placed by three different servers |
| **Queuing** | Only the AI is scarce, so only the AI has a line. Four answers run at once, eight people wait in order and see their place, and anyone else is answered by code at once. A place expires after 45 seconds, so a crashed server cannot block the line. If Redis is away, each server keeps its own line |
| **Circuit breaker** | A model, voice or Redis that keeps failing is skipped. After a rest, one request tries it before everyone else does. For models and voice, one server that finds a fault tells the others |
| **Scaling** | Restaurant lists and dictionary words are kept in memory for a minute. The order page asks the database when the next step is due, not every 4 seconds. Whatever decides safety, price or an order is always read fresh |
| **Too much load** | If no database connection is free, the reply is "very busy, nothing was changed" with a time to try again |
| **Sessions** | Stored in the database, so signing out works at once on every server. At most 10 devices a person. The profile page lists them |
| **Off switches** | `npm run switch -- ai off` (or `voice`, `orders`) reaches every server within 15 seconds, without a release |

Ordering itself has no queue on purpose. It is one short database transaction, and a person who said yes should hear at once whether it worked.

**Tested:** three copies of the app on one laptop with a real Postgres, each request sent to the next copy. The results are in the [README](README.md#load-test). It shows that servers can be added and lost safely. It does not show what Vercel's or Neon's free plan can carry, because we did not load those.

## When something fails

| Failure | What happens |
|---|---|
| A model is slow or silent | The next one is asked after 1.5 seconds, and the first good answer wins |
| Voice is down or over its limit | A clear message, and typing works. Replies fall back to the browser's own voice, Hindi or Indian English for Hinglish |
| Every model is down or out of quota | Rules answer. Simple requests work as normal |
| The AI has too many users | People wait up to 8 seconds in order, then code answers |
| Redis is down | Each server counts its own limits and keeps its own line. After two failures it is left alone for 10 seconds, so nobody waits for it |
| LangSmith is down or over its limit | Replies are not affected. It is left alone for 5 minutes, or an hour if the key or allowance is the problem |
| A server dies | The next request goes to another one. Carts, chats and confirmations are in the database |
| No database connection is free | "Very busy, nothing was changed", and when to try again |
| The browser disconnects | The answer still finishes, is saved, and appears after a refresh |
| A message is sent twice | Answered once |
| The database is down | Nothing is added or ordered |

## Trade-offs

| We chose | Over | Because | The cost |
|---|---|---|---|
| One app | Microservices | One person, five days, no money | Parts cannot scale separately |
| Postgres rules and dictionary | Vector search | A wrong "similar" dish is dangerous with allergies | New words need adding by hand |
| Three free models | One paid model | No budget | Quality varies and quotas are small |
| A waiting line only for the AI | A queue for every message | Code answers most messages in milliseconds | None that we know of |
| Order status on read | A queue and workers | Always correct without a worker | Nothing is pushed unless someone is connected |
| Asking two models when one is slow | Waiting for the first | Replies come sooner | Uses more of the free quotas |
| Fixed tools | Letting the model write SQL | One bad query could skip the allergy filter | Less flexible questions |

More detail is in [docs/adr](docs/adr), the [threat model](docs/threat-model.md) and the [runbook](docs/runbook.md).

## Growing

| Stage | Change |
|---|---|
| Now | A stateless app on as many servers as Vercel starts, one Postgres, Redis for shared numbers |
| About 10 times the load | A paid AI plan, which is the first real limit, then read replicas and a worker for order status |
| About 100 times | Orders split by city, a search engine for the catalogue, Kafka fed from `order_events` |

Each step should wait until measured load asks for it. The live site had only a light check with five users at once. The heavy test ran on a laptop.
