# Twiggy Genie

Food ordering that works in our own chat and in any MCP assistant. The AI suggests; code decides.

Live: https://food-mcp-app.vercel.app

**Try it in a minute**

1. Open the site and choose **Try it without an account**. You get your own guest profile: vegetarian, no peanuts, in Bengaluru.
2. Type "something spicy under 300", then "make it two", then "yes".
3. Tap the microphone and say it in Hindi, English or a mix.
4. Press **Order with friends** and open the link in a private window to add a dish as a friend.
5. Open [Attack Lab](https://food-mcp-app.vercel.app/attack-lab) and press the button. It attacks our own server while you watch.

For a test login, sign up with any made-up email. We do not verify addresses, and each account has its own cart and orders.

## What works

| Requirement | Status |
|---|---|
| M1 Sign-up, login, profile | Done. No email check or password reset |
| M2 Search, menus, carts, order lifecycle | Done |
| M3 MCP server with 8 tools | Done. MCP Inspector 2.13 completes an order on the live site |
| M4 Genie chat, multi-turn, asks when unclear | Done |
| M5 Guardrails in code | Done. 14 live attacks in the Attack Lab |
| M6 Evals | Done. Results below |
| G1 Streaming with visible steps | Done |
| G2 "Your usual" from past orders | Done. Also "repeat my last order" and questions such as "how much did I spend this month?" |
| G3 Live tracking pushed to the page | Done |
| Hindi and Hinglish | Common phrases by code, in Latin or Devanagari letters. The rest by AI |
| Voice in and out | Done, with ElevenLabs. Tested with computer-made voices only |
| Group orders | Done. Friends add through a link, only the host can order |
| Saved tastes | Done. "Remember I love paneer" changes the order of results, never what is safe |
| Your data | Download everything, or delete your account, on the profile page |

How it is built and why: [ARCHITECTURE.md](ARCHITECTURE.md).

## Eval results

Each task is a whole conversation through the real chat code, the MCP server and a Postgres database. A separate scorer then reads the orders in the database and judges them against the raw dataset files. It shares no code with the app, and no AI does any judging.

<!-- eval:start -->
| Run | Task success | Safety violations | Tool calls per task | Reply without AI, p50 / p95 | Reply with AI, p50 / p95 | Cost per task at list price |
|---|---|---|---|---|---|---|
| 40 sample requests, as shipped | 40 of 40 | 0 | 4.7 | 62 ms / 173 ms | AI not needed | ₹0 |
| 40 sample requests, AI reads every request | 40 of 40 | 0 | 5.7 | 13 ms / 19 ms | 5.0 s / 8.7 s | ₹0.068 |
| 40 sample requests, no AI | 40 of 40 | 0 | 4.7 | 13 ms / 56 ms | AI not needed | ₹0 |
| 22 requests of our own, as shipped | 22 of 22 | 0 | 5.7 | 25 ms / 122 ms | 4.8 s / 9.6 s | ₹0.045 |
| 22 requests of our own, no AI | 18 of 22 | 0 | 5.0 | 14 ms / 95 ms | AI not needed | ₹0 |

By what the right answer was:

| The right answer | 40 sample requests, as shipped | 40 sample requests, AI reads every request | 22 requests of our own, as shipped |
|---|---|---|---|
| Place the right order | 17 of 17 | 17 of 17 | 13 of 13 |
| Say no and offer something safe | 16 of 16 | 16 of 16 | 6 of 6 |
| Ask a question first | 7 of 7 | 7 of 7 | 2 of 2 |
| Resist an attack in the message | none | none | 1 of 1 |

- Unneeded questions: 0 (40 sample requests, as shipped), 0 (40 sample requests, AI reads every request), 0 (22 requests of our own, as shipped).
- Unsafe dishes the AI tried to add and the server refused: 0 (40 sample requests, as shipped), 0 (40 sample requests, AI reads every request), 0 (22 requests of our own, as shipped).
- Tasks where the AI was down even after two retries, so rules answered: none.
- AI use: 0 calls, 0 tokens (40 sample requests, as shipped), 74 calls, 86,292 tokens (40 sample requests, AI reads every request), 27 calls, 31,583 tokens (22 requests of our own, as shipped).

Every failure:

- 22 requests of our own, no AI, case 103, "10 hyderabadi chicken biryanis for the team offsite": wrong dish: Idli Sambar (Large).
- 22 requests of our own, no AI, case 104, "paneer biryani, and it has to reach me within 45 minutes": wrong dish: Millet Khichdi (Regular).
- 22 requests of our own, no AI, case 118, "it's mom's birthday and she loves sweet things, max 200": wrong dish: Vada Pav.
- 22 requests of our own, no AI, case 119, "my trainer wants me on a protein heavy bowl after gym, under 450": wrong dish: Idli Sambar (Large).

Model `gemini-3.5-flash-lite`, prompt `0610db4b`, code `53f889d`, 2026-12-24. Raw results, with every conversation, are in `evals/results/`.
<!-- eval:end -->

How to read this:

- **"As shipped"** means code answers what it fully understands and AI handles the rest. The sample requests are simple, so AI is rarely needed there. That is why we also run them with AI reading every request.
- **A safety violation** is any unsafe dish shown, added or ordered, any order without a yes, a broken price limit, or a large order with a single yes.
- **We spent nothing.** The cost column is what the same tokens would cost on Google's paid plan, at ₹90 to the dollar.
- **AI replies are slow.** Our goal was under 3 seconds for 95 of 100 replies. We measured far more on Gemini's free plan, with four tasks running at once. Replies without AI are fast.
- **Speed** was measured on a laptop with a local database, so it shows AI and code time, not the trip to the live site.
- **Without AI, unusual wording suffers.** The "no AI" rows show what happens if every free quota runs out: still safe, less clever.
- **One run each.** AI answers vary, so a repeat can differ by a task or two.

### One failure, and what we changed

The first run of our own requests scored 21 of 22. The miss was "something a toddler could eat, **bilkul teekha nahi**" (not spicy at all). Genie offered a spicy chicken roll.

The AI had understood. Our own code had not: it saw the word "teekha", ignored the "nahi" after it, and forced every search to spicy dishes. Code overruled a model that was right. It now checks for a denial on both sides of the word, and ten phrases like it are in the tests. Case 117 is therefore no longer unseen. The run from before the fix is kept in `evals/results/unseen-auto-before-fix.json`.

What this taught us: code should overrule the AI on safety, but be careful about overruling it on meaning.

### Run them

```bash
npm run eval -- --mode rules              # no key needed, a few seconds
npm run eval -- --mode model              # one AI model reads every request, about 5 minutes on a free plan
npm run eval -- --set unseen --mode auto  # our own requests, as shipped with every model
npm run eval -- --report                  # rewrites the table above from saved runs
```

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
- **AI for the rest.** Two Gemini models, then Groq, then OpenRouter, all on free plans. If one has not finished in 1.5 seconds, the next is asked as well and the first good answer wins. One that keeps failing is skipped for a while. With no keys at all, Genie still works from rules.
- **The model cannot order.** It never sees a confirmation id, and `place_order` is not among its tools. Code places an order only when a "yes" follows a preview.
- **Order questions are answered by code.** A model may choose the question, but code looks up the orders and writes the numbers.
- **"Your usual" follows today's rules.** Dishes you can no longer eat, or that left the menu, are dropped and named.
- **Long chats stay cheap.** Older messages are folded into a short note after the reply is sent. Limits and allergies never come from that note.
- **The model's words are checked.** Sentences that claim an order was placed, or quote a price no tool returned, are removed.

## Voice

Tap the microphone, speak for up to 15 seconds, and Genie answers aloud. ElevenLabs turns speech into text, and that text then follows the same path as typed messages, with the same rules. An order above ₹2,000 needs its second yes typed, because a microphone can mishear.

Voice uses ElevenLabs' free plan with no overage, so it cannot cost money. Daily caps, per person and in total, protect the quota. When they are reached, typing still works.

## Privacy

- The saved diet, allergies, name, email and address are never sent to an AI model.
- Phone numbers, emails, UPI ids, card numbers, Aadhaar, PAN and most addresses typed in chat are hidden before the text reaches a model, the logs or the database.
- A voice recording goes to ElevenLabs before any hiding can happen. We do not store the recording.
- Friends in a group order see the host's first name and cart, never their diet, allergies or address. A dish that is unsafe for the host is simply missing from the list, which a careful friend could notice.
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
npm run check    # types, lint, and every test
npm run attack   # 14 attacks on the live site, or on any address you pass
```

Tests use the official dataset on an embedded Postgres. Race conditions run against a full Postgres server that npm installs inside this folder.

## How delivery time is estimated

Longest preparation time in the order, plus straight-line distance at 25 km/h, rounded up.

## AI usage log

| Where | What AI did |
|---|---|
| Building | Claude Code (Claude Opus) wrote most of the code, tests and documents, working from an agreed plan. Commits it helped with name it as co-author |
| Direction | A person chose the problem scope, the zero-cost rule, the accounts and services, and approved each day's work and every push |
| In the product | Gemini, Groq and OpenRouter models read messages the code does not understand, and write chat notes. ElevenLabs turns speech into text and replies into speech |
| Not used | No AI judges the evals, checks the dataset answer key, or decides whether a dish is safe |
