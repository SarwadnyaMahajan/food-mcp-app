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

## 10. A waiting line for the AI only
Free AI plans are the one thing that runs out when many people come at once, so four answers run at a time and up to eight people wait in order. The line lives in Redis, so all servers share it. Orders have no queue: they are one short transaction, and people should hear at once whether it worked. **The cost:** in a rush some people get a plainer answer from code. **Reconsider if** we pay for a larger AI plan, or real kitchens need orders delivered to them.

## 11. LangSmith, with numbers only
Logs show that something was slow; a trace shows which step. Notes are taken in memory and sent after the reply. We write them ourselves instead of using the automatic AI SDK tracing, because that would send every prompt, and most replies need no AI and would not appear at all. **The cost:** by default you see that a reply went wrong, but not its words. **Reconsider if** people can agree to share their chats, or we need alerts across many services.

## 12. A cart for each chat, not for each person
A new chat feels like a new order. With one cart per person, yesterday's dishes were still in it, and a dish from another restaurant was refused for no visible reason. Now each chat has its own cart, allergies mentioned in it and bill. **The cost:** a dish added from Claude no longer shows in the web cart, only once it is ordered. An allergy mentioned in one chat is not known in the next, so Genie says to add it to the profile, which always applies. **Reconsider if** people want to move dishes between chats.

## 13. Hinglish from a phrasebook, not from the AI
Most replies are written by code, so they were English even when the question was Hinglish. Asking a model to translate would add seconds, use the free quota and could change a price or an allergy. A phrasebook does it at once, and a test checks that every sentence keeps its numbers and names. **The cost:** a new sentence needs a Hinglish line, or the test fails. **Reconsider if** Genie should speak several more languages.

## 14. An allergy is remembered, a note is not trusted
"I am allergic to milk" is saved in the profile at once, because asking again is annoying and forgetting is dangerous. Chat can only add allergies. Removing one is done by hand in the profile. "No dairy today" and "my friend is allergic to nuts" stay in that chat. A note for the chef is only text that a kitchen may overlook, so an allergy written there also becomes a rule. **The cost:** someone who misspeaks has to open the profile to undo it.

## 15. Our own small sign-in for assistants
Real food apps let Claude sign in instead of asking people to copy a token, and the MCP standard describes how. We wrote the few parts it needs, about 150 lines, because it hands out the same tokens `/mcp` already checks. Copied tokens still work, as the brief asks. Apps register themselves; we do not support the newer way, where the server fetches a web address the app names, because that opens another way in. **The cost:** we own security code, so every rule has a test. **Reconsider if** we need several scopes, or a company wants its own login.

## 16. Paying is a clear demo
There is no real kitchen, so taking money would be wrong. The UPI code holds a sentence, not a payment address, so no app can pay it by accident. Offers are two fixed rules in code, and one is used only when someone asks, so a normal total never changes. **Reconsider if** a payment provider is added. The order should then wait for the provider's own message, never for a person saying "paid".

## 17. Two more tools, next to the eight
The brief fixes eight tool names, and those stay exactly as they are. Complaints and ratings did not fit any of them: hiding a ticket inside `track_order` would make a tool that only reads also write. So there are two new ones. Code asks what went wrong and checks the claim against the order. **The cost:** two more tools for an assistant to choose from, and without a care desk nobody answers, which Genie says each time.

## 18. The care desk opens with a secret
Tickets are other people's problems, and we cannot prove who owns an email address, so a list of staff emails would not be safe. The operator sets one long secret instead, and without it the page does not exist. **The cost:** we do not know which person answered. **Reconsider if** more than one or two people answer tickets. Then each needs an own account with a second factor.

## 19. Planned orders are ordinary orders with a time
An order for 8 pm is placed at once, after the same bill and the same yes, and the kitchen starts when it is due. Status is worked out when somebody looks, so nothing has to run at 8 pm, which the free hosting could not promise. A saved allergy or diet checks waiting orders right away. **The cost:** the price is fixed when it is placed. **Reconsider if** a real kitchen has to be told at the right moment. That needs a scheduler.

## 20. Family cards only add rules
A meal for Mom follows her card and the account's own rules together, even when only she eats it. That can hide a dish that would be fine for her, but nobody has to work out whose rules win, and a mistake can only make the choice smaller. Cards accept only allergens we have data on.

## 21. Google sign-in in our own login
Neon offers a ready-made login with Google. It keeps its users in its own tables, while orders, allergies and assistants' sign-ins belong to ours, so every Google user would exist twice. Neon also says its shared Google app is not for live sites. Better Auth, which we already run, can do Google itself. We ask only for name and email and store none of Google's keys. **The cost:** someone who signed up with a password and never confirmed the address has to connect Google in their profile first. **Reconsider if** we no longer want to run a login ourselves.
