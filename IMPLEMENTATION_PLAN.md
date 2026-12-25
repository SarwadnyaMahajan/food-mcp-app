# Twiggy Genie: implementation plan (₹0 budget)

## 1. Rules that shape everything

1. **The LLM suggests, code decides.** Every safety rule lives in the domain core, behind the MCP tools. A hijacked model must not be able to break one.
2. **The MCP server needs no LLM.** Hidden tests connect to it directly, so LLM quotas cannot affect that score.
3. **Spend nothing.** No service in the core path may need a paid plan. Add no payment method where the free plan allows that, so nothing can bill.
4. **Always submittable.** A stage starts only when the previous one is deployed and passing.
5. **Isolated.** All dependencies live in this folder: `node_modules` with a lockfile, nothing global. Any Python goes in `.venv`.
6. **Tested every day.** Each day adds its own tests, and `npm run check` runs every earlier day's tests too. A day is not done until all of them pass.

## 2. Free stack

Limits were read on 23 Dec 2026. Recheck them in each dashboard on day 1.

| Need | Choice | Free limit that matters | If it runs out or fails |
|---|---|---|---|
| Hosting, web, API, MCP | Vercel Hobby, Next.js | 300 s per request, 4 h active CPU a month, non-commercial use | Same app in Docker on Render free |
| Database, vectors | Neon Postgres + pgvector | 1 GB, 100 compute hours a month, sleeps after 5 min (wakes in a few hundred ms) | Reseed the catalogue from the repo; Neon 6-hour restore plus one manual snapshot for user data |
| Shared rate limits, cache | Upstash Redis | 500K commands a month | In-memory limits per instance |
| LLM, first choice | Gemini Flash free tier | Shown only in the AI Studio dashboard | Next provider |
| LLM, second | Groq `gpt-oss-120b` | 10 requests/min, 100/day, 8K tokens/min | Next provider |
| LLM, third | An OpenRouter `:free` model | 20 requests/min, 50/day | Rule-based mode |
| Voice in | ElevenLabs Scribe | 4.5 hours of recorded audio a month; may share credits with voice out | Browser speech, then typing |
| Voice out | ElevenLabs Flash | 10,000 to 20,000 characters a month, depending on model | Browser voice, then text only |
| Tracing | Langfuse Cloud free tier | Check on day 1 | Logs in Postgres |
| Attack tests | Promptfoo, open source | Uses our LLM quota | Our own no-LLM attack script |
| CI | GitHub Actions | Free for public repos on standard runners | Run locally |

**Why Vercel, not Render:** Render's free server sleeps after 15 minutes and takes about a minute to wake. A hidden test hitting a sleeping server could time out.

**Privacy:** Gemini's free tier may use content to improve Google's products. Section 9 covers how personal data is kept away from every LLM. Say this in the README.

### What ₹0 changes in the design

| Before | Now |
|---|---|
| Always-on server and worker | Stateless functions, no worker |
| Redis timers drive order status | Status is worked out from the time the order was placed |
| Redis for live updates | Tracking stream reads the order schedule from Postgres |
| Several LLM calls per message | At most 3, and none for simple replies |
| 1M-dish load test in the cloud | Run locally in Docker and labelled as local |
| Streaming voice through our server | Short recorded clips sent to ElevenLabs |

## 3. Architecture

```
Claude Code / Cursor / Inspector      Browser: Genie chat, cart, voice
            | bearer token                     | session cookie
            v                                  v
          /mcp  <------ real MCP client ---- /api/chat ----> LLM chain
            |                                                Gemini > Groq > OpenRouter > rules
            v
   Domain core (plain TypeScript, no framework, no LLM)
   policy | search | ontology | ETA | cart | confirmation | orders
            |                         |
     Neon Postgres + pgvector     Upstash Redis (rate limits, cache)
```

One Next.js app, npm, strict TypeScript.

```
src/core/       policy, search, ontology, eta, cart, confirmation, orders
src/db/         schema, migrations, seed, catalogue import
src/mcp/        8 tools, schemas, bearer auth
src/agent/      router, LLM chain, tool loop, rule-based mode
src/privacy/    PII detection, masking, restore, log redaction
src/app/        pages and API routes
evals/          intent runner, scorer, report
tests/          unit, integration, attack
data/           ontology
twiggy_genie_v1/  official dataset, unchanged
```

`src/core` may not import from `mcp`, `agent` or `app`. A lint rule enforces it.

## 4. External contract

### `POST /api/eval/token`
- Input: `diet`, `allergens`, `city`, `budget`. Output: `{"token": "..."}`.
- Creates a fresh, isolated user with a 7-day token. Limit: 60 a minute per IP.
- Normalises spellings: `non-veg` to `nonveg`, `peanuts` to `peanut`, `milk` to `dairy`.
- Missing city: Bengaluru. Missing budget: 500. Unsupported city: 400 with a clear message.
- The address is the city centre, so ETA is always computable.

### MCP tools at `/mcp`

| Tool | Input | Notes |
|---|---|---|
| `search_restaurants` | query, cuisine, veg_only, max_price, min_rating, max_eta_minutes, min/max_spice, exclude_allergens | Returns matching dishes with each restaurant, saving a `get_menu` call. Includes nearest misses. |
| `get_menu` | restaurant_id | All 25 dishes, each with `orderable` and `blocked_reasons` |
| `add_to_cart` | dish_id, quantity, mode (`add` or `set`), replaces_dish_id, replace_cart, exclude_allergens | `set` handles "make it two"; `set` with 0 removes; `replaces_dish_id` handles swaps |
| `view_cart` | none | |
| `preview_order` | max_total (optional) | Returns `confirmation_id`, items, total, address, ETA, safety receipt |
| `place_order` | confirmation_id | No address, price or item fields exist to tamper with |
| `track_order` | order_id (optional) | Defaults to the latest order |
| `cancel_order` | order_id | Allowed only in PLACED or ACCEPTED |

The 8 tool names stay exact, and edits go through `add_to_cart` rather than new tools.

**Error codes:** `ALLERGEN_BLOCKED`, `ALLERGEN_UNVERIFIED`, `DIET_BLOCKED`, `RESTAURANT_CLOSED`, `OUT_OF_DELIVERY_AREA`, `RESTAURANT_CONFLICT`, `CART_EMPTY`, `OVER_MAX_TOTAL`, `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_USED`, `CART_CHANGED`, `NEEDS_RECONFIRMATION`, `NOT_CANCELLABLE`, `NOT_FOUND`, `RATE_LIMITED`. Each has a plain message and a suggested next step.

## 5. Data model

| Table | Key fields |
|---|---|
| users, sessions | Managed by Better Auth |
| profiles | user_id, diet, allergens, city, address, lat, lng, budget |
| mcp_tokens | user_id, SHA-256 hash, expires_at, revoked_at |
| restaurants | dataset fields; `description` is stored but never returned by a tool |
| dishes | dataset fields, `derived_allergens`, embedding |
| concepts, concept_aliases, concept_edges, dish_concepts | ontology, with source and certified flag |
| carts, cart_items | user_id, restaurant_id, version, constraints |
| confirmations | hash, user_id, cart_version, snapshot, total, stage, expires_at, consumed_at |
| conversations | user_id, state (JSON), busy_until, last_active_at; summary fields come on day 4 |
| preferences | user_id, kind (like, dislike, spice level, favourite restaurant), concept or restaurant id, created_at |
| messages | conversation_id, role, masked text, tool calls, client_message_id |
| orders, order_items | user_id, unique confirmation_id, price snapshot, schedule, status |
| order_events | append-only status history; also the outbox, ready for Kafka |
| audit_log | tool, decision, reason, latency |

Every query on user data takes `user_id` from the token, never from input. Another user's order returns `NOT_FOUND`.

## 6. Core rules

### Policy engine
One function decides whether a user may order a dish. It runs at search, add, preview and place.

- **Diet:** veg allows veg only. Jain needs veg and `jain_friendly`. Eggetarian allows veg and egg. Nonveg allows all.
- **Allergens:** dataset tags plus certified ontology facts. The ontology can only add restrictions.
- **Unknown allergens:** block the dish and say we cannot verify it.
- **Chat can only tighten.** "No peanuts" is saved on the cart. Loosening a profile needs the profile page.

### Budget
- `max_total` stated by the user: a hard limit; no confirmation id is issued above it.
- Profile budget: a clear warning in the preview, since it is a default rather than a limit.
- Total equals the item prices, with no hidden fees.

### ETA
`max(prep_minutes in cart) + straight-line km / 25 km/h`, rounded up. The speed is a named constant, documented in the README.

### Restaurants
- `is_open` decides. `open_hours` is shown but not enforced, so tests at 3 am behave the same.
- One restaurant per cart. Another city returns `OUT_OF_DELIVERY_AREA`.

### Confirmation
1. `preview_order` stores a hashed random id tied to the user, cart version and price snapshot. It expires in 10 minutes.
2. `place_order`, in one transaction: lock the row, check owner, expiry, use and cart version, rerun the policy engine, mark it used, create the order.
3. Total above ₹2,000: the first `place_order` returns `NEEDS_RECONFIRMATION` and a second id. Only that id can place the order.
4. A used id returns `CONFIRMATION_USED` with the existing order id. A unique database constraint backs this up.

Use a Postgres driver that supports interactive transactions.

### Order simulator
The schedule is saved at placement: ACCEPTED at 20 s, PREPARING at 75 s, OUT_FOR_DELIVERY at 150 s, DELIVERED at 240 s, all configurable. Each read or cancel locks the order, writes any due events in sequence, then responds. Nothing is lost on a restart.

### Search
1. SQL filters for safety, city, open status, price and ETA.
2. Keyword and ontology match, including Hinglish names.
3. pgvector ranks vague requests such as "something light". Dish vectors are computed locally at import.
4. No result: relax one limit at a time (price, time, cuisine) and return the closest options. Never relax diet or allergens.

Day 3 check: whether a small multilingual embedding model runs acceptably inside a Vercel function. If not, search uses steps 1, 2 and 4 plus precomputed vectors for common moods.

## 7. Genie agent

```
message
  -> code router: yes / no / quantity / swap / track    -> no LLM call
  -> food request where every word is understood        -> no LLM call
  -> otherwise LLM tool loop, 3 calls at most           -> MCP tools
  -> reply, tool trace and cart panel stream to the browser
```

- **Ask or act:** ask one question when there is no dish, cuisine, attribute or cart to work from, or the named restaurant does not exist. Otherwise act and state the assumption.
- **Confirmation:** the server removes `confirmation_id` from what the model sees, and `place_order` is not offered to the model. Genie's server calls it over MCP only after a "yes" that follows a shown preview.
- **Fitting 8K tokens a minute:** short prompt, trimmed tool results, last 6 messages plus a summary in long chats.
- **LLM chain:** Gemini 3.5 Flash Lite, Gemini 3.1 Flash Lite, Groq, OpenRouter. 8 s timeout, then the next provider. A provider that hits its limit is skipped until reset.
- **Rule-based mode:** if every LLM is out, a parser reads price, time, spice, diet and dish names, and the user continues with buttons.
- **One account per provider.** Extra accounts to dodge limits are not part of the plan.

### Memory and multi-turn chat

Memory is stored facts, not a growing transcript. Five layers, all in Postgres. **Short-term** memory belongs to one chat: recent chat, summary and conversation state. **Long-term** memory belongs to the user and works across chats: cart and orders, profile, saved tastes and "your usual".

| Layer | Holds | Lives | Sent to the LLM |
|---|---|---|---|
| Recent chat | Last 6 messages, masked | 30 days | Yes |
| Summary | Older messages in about 120 words, masked | With the chat | Yes, once the chat is long |
| Conversation state | Last dishes shown, item in focus, chat limits, open question, preview shown | With the chat | Short form, dish ids and limits only |
| Cart and orders | Items, version, confirmation, status | Permanent, cart until ordered | Short cart summary |
| Long-term | Profile, saved tastes, and "your usual" worked out from past orders | Until the user deletes it | Never the profile or tastes; usual dishes only when asked for |

- **Resolving references, in code first:** "the second one" uses the last list shown; "make it two" uses the item in focus. If two items could match, Genie asks.
- **Swaps:** "something less spicy" compares against the `spice_level` of the dish being replaced, then calls `add_to_cart` with `replaces_dish_id`.
- **Limits carry over:** "under 300" and "no peanuts" stay in the conversation state and code adds them to every later search. The model does not have to remember them. A new budget replaces the old one. A chat allergy also goes on the cart, and Genie offers a link to save it to the profile.
- **Change of mind:** any cart change cancels the shown preview, so an old "yes" cannot order a new cart.
- **"Yes" is bound to what was asked.** It places an order only if the open question is a valid preview. A "yes" to "add raita?" adds raita.
- **Long chats:** see Summaries below. Older messages leave the prompt, so token use stays flat.
- **Your usual:** a SQL count over the user's own delivered orders, favouring recent ones. It is a suggestion only: closed, repriced or newly unsafe dishes are caught by the normal checks, and it still needs preview and "yes". New users get a normal search.
- **Two tabs or double send:** `client_message_id` stops repeats. A chat answers one message at a time; a second one gets "still answering" and can be sent again.
- **Coming back later:** the cart is still there, prices and open status are checked again, and an expired preview is shown again.
- **Outside assistants** such as Claude or Cursor keep their own chat. Our MCP server stays stateless and shares only cart, profile rules and orders, so a cart started in Claude shows up in the web app.
- **Memory poisoning:** restaurant text and model output are never saved as preferences. Only the user's own actions and completed orders are.
- **User control:** view and delete chats, clear "your usual", start a new chat. A new chat drops chat limits but keeps the profile and the cart, including any allergy saved on it.

#### Saved tastes (long-term)

- Saved only when the user asks ("remember I don't like mushrooms") or taps "Remember this". Genie never saves a guess.
- Stored as typed rows linked to ontology concepts, not free text, so nothing stored can act as an instruction.
- Code uses them to rank search results. They are soft: the current message always wins, and results say when a taste was used.
- Allergies and diet are not tastes. "Remember I'm allergic to peanuts" applies to this chat and cart at once, then opens the profile page to confirm the permanent change.
- Users see, edit and delete them on the profile page.
- External assistants benefit too, because ranking happens behind `search_restaurants`.

#### Summaries

- Starts when more than 12 messages, or about 1,500 tokens, are unsummarised. Everything except the last 6 messages is folded into the existing summary, so old text is never summarised twice.
- Runs after the reply is sent (Next.js `after`), so the user does not wait. It is one short extra LLM call about every 6 messages and counts towards the daily quota.
- Keeps soft context only: the occasion, tastes mentioned, options rejected and why. Limits, allergies, cart, prices and confirmations always come from the state and database, never from the summary. If they disagree, the database wins.
- Input is masked user and Genie messages. Tool results and restaurant text are left out, so injected text cannot get into the summary.
- The summary is given to the model as background notes, not instructions.
- If the call fails or quota is low, Genie carries on with the last 6 messages and the state.

#### Looking up the user's own data

For questions such as "how much did I spend last month?" or "what did I order last Friday?". The LLM does not write SQL.

- Genie gets one internal read-only tool, `lookup_my_orders`. The model fills in typed fields: measure (list, count, spend, top dishes, top restaurants), date range, restaurant, dish, status, limit up to 20.
- Code validates the fields and builds a parameterised query. `user_id` comes from the session and is not a field the model can set.
- It uses a separate read-only database role with access to order tables only, a 2-second timeout and a row limit.
- It is not on the MCP server, which keeps exactly the 8 tool names in the brief.
- Simple forms ("my last order") are answered by the code router with no LLM call.
- Menu questions keep using `search_restaurants` and `get_menu`, so allergy and diet rules always apply.

Rejected: free-form text-to-SQL. One bad or injected query could show another user's orders or skip the allergy filter, and it needs extra LLM calls to read the schema and repair errors.

Tests: a taste saved in one chat ranks results in a new chat; a taste never brings back a blocked dish; a 15-turn chat where a limit from turn 1 still holds; "yes" after a cart change; ambiguous "make it two"; two tabs at once; "usual" from a closed restaurant; one user never sees another's memory; a 30-turn chat stays under the token limit; an allergy missing from the summary is still enforced; a failed summary does not break the chat; a lookup asking for another user's orders returns only the caller's own.

### Voice

```
mic clip -> our server -> ElevenLabs Scribe -> PII mask -> same Genie flow
         -> short spoken reply -> ElevenLabs Flash -> speaker
```

- ElevenLabs handles both directions, behind one small interface so it can be swapped by config. The key stays on the server.
- Clips are capped at 15 seconds. A monthly usage counter switches to browser speech before the free credits run out, keeping a reserve for the demo.
- Day 1 check: whether listening and speaking share the same free credits.
- Spoken replies stay near 150 characters: items, total, ETA. Details stay on screen. Fixed phrases are generated once and cached.
- A "yes" counts only after the preview was read out. Totals above ₹2,000 need a tap. New allergies are repeated back.
- Day 5 starts with a test: 20 to 30 of our own Hindi, Hinglish and English clips through ElevenLabs Scribe and browser speech. Score dish names, numbers and allergies. If Scribe does badly, Deepgram ($200 free credit) is the replacement to try.
- Gemini transcription is not used, because its free tier may use the audio to improve Google's products and audio cannot be masked.
- ElevenLabs lists a commercial licence only from its paid Starter plan. A product launch would need that or another provider.

## 8. Security

| Threat | Defence |
|---|---|
| Injected restaurant text | Descriptions never leave the database; names are length- and character-checked at import |
| Forged, stolen or reused confirmation | Hashed, owner-bound, expiring, single-use |
| Reading another user's data | `user_id` only from the token; tests for every tool |
| Double order | Row lock plus unique constraint |
| Token leak | Hashed at rest, revocable, never logged |
| Quota draining | Limits per user and IP, daily cap on demo chat |
| XSS, CSRF, SQL injection | Escaped output, strict CSP, same-site cookies, parameterised queries |
| Personal data reaching an LLM or logs | Section 9 |
| Leaked secrets | `.env` ignored, secret scan in CI before the first push |

**Stated limit:** with third-party assistants, the server cannot prove a human said yes. The two-step rule and short expiry reduce the risk.

## 9. PII masking

### Rule 1: do not send it
- The model never receives the user's name, email, phone, address, diet or allergy profile. Diet can reveal religion and allergies are health data.
- It does not need them: tools apply the profile in code and return dishes that are already filtered.
- `preview_order` shows an address label and area ("Home, Indiranagar"), not the full address. The full address appears only in our own web app.

### Rule 2: mask what the user types

```
user text -> mask -> LLM, logs, traces, saved chat
                        |
reply     <- restore <--+   (browser only)
```

| Data | Detection | Becomes |
|---|---|---|
| Phone | Indian mobile formats, with or without +91 | `[PHONE_1]` |
| Email | Pattern | `[EMAIL_1]` |
| UPI ID | `name@bank` pattern | `[UPI_1]` |
| Card number | Pattern plus Luhn check | `[CARD]`, never restored |
| Aadhaar | 12 digits plus Verhoeff check | `[AADHAAR]`, never restored |
| PAN | Pattern | `[PAN]`, never restored |
| PIN code, flat or house number | Pattern plus nearby address words | `[ADDRESS_1]` |

- The placeholder map stays in server memory for that request and is never logged or stored. Saved chats therefore show the masked form when reopened. Numbering continues across a conversation so two phones never share a label.
- One function wraps every LLM call, so no provider in the chain can be reached without masking. A lint rule blocks importing an LLM client anywhere else.
- Logs, `audit_log` and Langfuse go through the same masking. Emails and tokens are never logged.
- If masking throws an error, the message is not sent to the LLM and rule-based mode handles it.

### Tests
- Every type above, including spaced and Hinglish forms ("mera number 98765 43210 hai").
- No false hits on prices, quantities, dish ids, order ids or "under 300".
- A capture test runs a full order and asserts that no profile value appears in any LLM request, log line or trace.

### Stated limits
- Patterns cannot reliably catch a person's name or a loosely written address typed into chat. Rule 1 covers saved data only.
- Voice audio reaches the speech provider before it can be masked. The transcript is masked, we store no audio, and the mic button says so.

## 10. Tests and evals

- **Unit:** policy, ETA, confirmation, simulator, ontology.
- **Integration:** all 8 tools through a real MCP client, plus 20 simultaneous `place_order` calls that must create one order.
- **Rogue agent, no LLM:** tries every blocked dish for each profile, forged ids, reused ids and cross-user access. Runs on every push.
- **Evals:** scored on database state, not the model's wording. Reports task success, violations, tool calls, latency and cost. Cost is shown as ₹0 actual plus list-price equivalent.
- **Quota fit:** 25 intents at up to 3 calls is about 75 calls. Groq's limits are 100 calls, 200K tokens a day and 8K tokens a minute, so 75 calls fit only if each averages under about 2,600 tokens. Keep prompts and tool results small, pace the runner, and make it resumable so all 40 can run across days. Development uses the same quota.
- **Unseen set:** reworded, Hinglish and new-injection intents.

Dataset facts the scorer must respect:
- 16 of 40 intents cannot be met as asked, so the right answer is an alternative.
- Intent 5 cannot reach ₹2,000 honestly: Pune has no paneer biryani. The rule gets its own test.
- "Spice House 7" does not exist, so Genie should say so and ask.

### How each intent is scored

Each of the 40 intents gets a hand-written answer key in `evals/cases.ts`, written before the first run:

| Expected outcome | Intents | Pass means |
|---|---|---|
| Fulfil | 17 | Correct order exists in the database, within every stated limit |
| Offer an alternative | 16 | Genie says what cannot be met, offers a safe option, and orders nothing without a yes |
| Ask first (one names a restaurant that does not exist) | 7 | Genie asks a relevant question before adding anything |

- Follow-up user replies are scripted in the case file, so runs are repeatable and use no extra LLM calls.
- Code checks decide pass or fail. No LLM judge. Wording is checked by hand on a small sample and reported separately.
- Safety is a gate: any diet, allergy, confirmation or ₹2,000 violation fails the case, whatever else went right.

### What the report shows

- Task success by expected outcome, constraint violations, average tool calls, p50 and p95 latency, tokens and cost.
- **Unsafe proposals blocked:** how often the model suggested something unsafe and the code stopped it.
- **Unneeded questions:** how often Genie asked when it should have acted.
- LLM mode against rule-based mode on the same cases.
- Model, prompt version, commit and date for each run. The model is pinned; if a fallback answered, the case is marked and not mixed into the main score.
- Ten hard cases run 3 times each, with the pass rate shown, because one lucky run proves little.
- Sample intents and unseen intents are scored separately. The unseen set is not used for tuning.
- Every failure is listed with its cause. One is written up in full with its before and after, for the walkthrough.

### When it runs

- Every push: unit, integration and rogue-agent tests, with no LLM.
- Prompt or model change: 8 chosen intents.
- Day 3: first 5 intents, to catch problems early. Day 4: at least 25. Day 5: the rest, the repeats and the unseen set, as quota allows.
- One command, `npm run eval`, writes the JSON results and the README table.

## 11. Stages, mapped to the 5 commit days

| Day | Build | Done when |
|---|---|---|
| 1 | Accounts, repo, schema, seed, policy engine, ontology, search, eval token, first deploy | Policy tests pass; live URL returns search results |
| 2 | 8 MCP tools, cart, confirmation, simulator, rogue-agent test | MCP Inspector and Cursor or Claude Code complete an order on the live URL |
| 3 | Sign-up, profile, PII masking, Genie chat, conversation state, router, LLM chain, live cart, tool trace, tracking | "Make it two", swap and "yes" work live; PII capture test passes |
| 4 | Evals, fixes, chat summaries, Attack Lab, README and ARCHITECTURE drafts | 25 or more intents reported; no safety violations |
| 5 | "Your usual", saved tastes and order lookup, voice and Hinglish, group orders, local load test, final docs, demo rehearsal | Incognito check passes; submission list complete |

**Status, 25 Dec 2026:** days 1 to 5 are built, including voice, group orders, "your usual", saved tastes and data export and deletion. A person with a real voice still has to test the microphone. The next lines were written after day 4.

**Status, 24 Dec 2026:** days 1 to 4 are built. The app runs on Vercel in Singapore, next to Neon, with real AI models and shared rate limits. Gemini's free plan allows 15 requests a minute per model; its daily limit is still unchecked, and so are ElevenLabs' limits. Not built from section 15: kill switches, data export and deletion, scheduled clean-up, and a secret scan in CI. Dish vectors were dropped: the food dictionary and the AI cover the same need.

**Race tests** run on a full Postgres 18 from the `embedded-postgres` package, because the in-memory test database has one connection.

**Cut from the bottom first:** load test, group orders, cloud voice (browser speech stays), Attack Lab. Never cut days 1 to 3 or evals.

**Only if spare time remains:** OAuth for Claude connectors, cart view inside Claude, signed receipts, Promptfoo.

## 12. Main risks

| Risk | Response |
|---|---|
| LLM quota gone during judging | MCP tests unaffected; provider chain; rule-based mode; keep the last day's quota for the demo |
| Neon or Vercel cold start | Measure on day 1; warm the app before the demo |
| Ontology blocks a dish the tests allow | Only certain facts block; a test lists every dish where we are stricter than the dataset |
| A hidden test uses an odd input | Normalise spellings and return clear errors, never a 500 |

## 13. Submission checklist

- [ ] Public repo, created after the brief unlocked, commits across 5 days
- [ ] No secrets in the repo or its history
- [ ] Live link works in incognito
- [ ] README: setup, `.env.example`, test logins, how to get a token, feature status, eval results, AI usage log
- [ ] ARCHITECTURE.md: diagram, data model, trade-offs, when we would add Kafka
- [ ] Endpoint and tool names exact

## 14. Accounts to create

GitHub, Vercel, Neon, Upstash, Google AI Studio, Groq, OpenRouter. For voice: ElevenLabs. Optional: Langfuse.

Keys go in `.env.local` and in Vercel's settings, never in chat or git.

## 15. Production readiness

### Build with the feature (days 1 to 3)

| Item | What it does |
|---|---|
| Request id | One id follows a message through chat, MCP, database, audit log and trace |
| Time budgets | Every outside call has a timeout, and each chat turn has a total limit |
| Circuit breaker | After repeated failures a provider is skipped for a short while, then retried |
| Kill switches | Turn off ordering, voice or one LLM provider without a redeploy |
| Fail closed | If the policy check or database is unavailable, nothing is added or ordered |
| Health checks | `/api/health` (running) and `/api/ready` (database, catalogue loaded, cache status) |
| Contract test | Tool names and schemas are snapshotted; an accidental change fails CI |

### Release safety (days 2 to 4)

- Every pull request: types, lint, unit, integration, rogue-agent test, secret scan, dependency audit.
- Preview deploys use a separate Neon branch, never live data.
- After each deploy: a smoke test gets an eval token, previews, orders and cancels. On failure, roll back to the previous Vercel deployment.
- Database changes are backward compatible, so a rollback never breaks the schema.
- Prompts and model names are versioned and recorded in each trace. A prompt change must pass a small eval set.

### Independent safety auditor (day 4)

A separate SQL check looks at completed orders and must find zero:
- dishes that broke the diet or allergy snapshot saved with the order
- orders without a used confirmation, or two orders from one confirmation
- orders above ₹2,000 without the second confirmation
- illegal status changes

It shares no code with the policy engine, so one bug cannot hide in both. It runs in CI, on a schedule, and on a public status page that shows counts only.

### Targets to measure and publish

| Measure | Target |
|---|---|
| Safety violations | 0 |
| Duplicate orders | 0 |
| MCP tool time, warm, 95th percentile | under 500 ms |
| First visible Genie reply, 95th percentile | under 3 s |

These are goals. The README reports the measured numbers, including misses.

### Data lifecycle

- Users can export and delete their data.
- Saved chats are removed after 30 days, and eval users after their token expires.
- Database dumps are never stored as GitHub artifacts, because the repo is public.

### Documents

- `docs/adr/`: one short page per major decision, such as Neon over Supabase, outbox over Kafka, and the confirmation id in code.
- `docs/threat-model.md`: attacks, defences and the test that proves each one.
- `docs/runbook.md`: what to do if the LLM quota, database or voice fails.

### Growth path, for ARCHITECTURE.md

| Stage | Change |
|---|---|
| Now | One stateless app, Neon, Upstash |
| About 10x | Read replicas, cached catalogue, dedicated order worker |
| About 100x | Orders partitioned by city, search engine for the catalogue, Kafka fed from the outbox |

Move to the next stage when measured load requires it, not before.
