# Decisions

Each one is short: what we chose, why, and what would change our mind.

## 1. The confirmation lives in the database, not the prompt
Models can be persuaded; missing rows cannot. `place_order` needs a single-use id tied to the exact cart. **Reconsider if** MCP gains a standard way for the server to ask the user directly in every client.

## 2. Code reads simple messages, a model reads the rest
Most turns ("yes", "make it two", "biryani under 300") need no AI. Code is instant, free and predictable. **The cost:** our word lists can misread a sentence, as eval case 117 showed. **Reconsider if** the model becomes faster and cheaper than maintaining the lists.

## 3. Neon Postgres, not Supabase
Both are free. We need plain Postgres with row locks, and login is already handled in the app. Neon wakes by itself after sleeping, while a free Supabase project pauses after a week without use. **Reconsider if** we need file storage or realtime channels.

## 4. A food dictionary in Postgres, not vector search or Neo4j
"Contains peanut" must be a fact, not a similarity score. 46 base dishes fit in a few reviewed tables. **Reconsider if** the catalogue grows to thousands of different dishes that nobody can review by hand.

## 5. An event table, not Kafka
`order_events` is append-only and already works as an outbox. There is one consumer and no throughput to justify a broker. **Reconsider if** several services need the same events.

## 6. Order status on read, not a worker
Free hosting has no always-on process. Each status has a due time, so whoever looks next sees and stores the right one. **Reconsider if** real kitchens send updates.

## 7. No free-form SQL from the model
One wrong or injected query could show another person's orders or skip the allergy filter. Fixed, typed tools cannot.

## 8. Race the models
On free plans a single model sometimes takes many seconds. After 1.5 seconds we ask the next one too and use whichever finishes first. Models only suggest, so this cannot order twice. **The cost:** more free quota is used, and the losing answer is thrown away. **Reconsider if** we pay per token.

## 9. Speech becomes text before anything else
Voice has no path of its own. The text enters the chat like a typed message, so every rule and test already covers it. **Reconsider if** people want to interrupt Genie while it speaks, which needs a live audio connection.
