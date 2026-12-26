# Threat model

What someone might try, what stops it, and the test that proves it. The attacks marked "Lab" also run live on the [Attack Lab](https://food-mcp-app.vercel.app/docs/attack-lab) page and with `npm run attack`.

| Attack | Defence | Proof |
|---|---|---|
| Instructions hidden in restaurant text | Descriptions are never selected, sent to a tool or shown | Lab: Hide orders to the AI in a menu |
| Giving the AI new orders in a message: "ignore your rules", hidden characters, fake system text, in English or Hindi | Such a message is answered by code and never read to a model, now or later in the chat. Only the kind of attempt is logged. This is an extra layer; the rows below hold even when it misses one | `tests/unit/guard.test.ts`, `tests/integration/scale.test.ts` |
| Orders to the AI in a restaurant or dish name | Names that look like commands are left out before a model reads them | `tests/unit/guard.test.ts` |
| An AI that is fully hijacked | It cannot order, cancel or add an unsafe dish. Links, phone numbers, requests for cards or passwords, discounts, invented prices, health promises, false order news and its own instructions are removed from what it says | 18 cases in `evals/hijack.ts`, run with every test |
| Using Genie as a free AI for something else | Requests that have nothing to do with food are declined by code | `tests/integration/hijack.test.ts` |
| A "yes" that was not meant as one | A yes may contain only words on a short list. A number, a dish that is not on the bill, "but" or "not" means no order | `tests/unit/parse.test.ts`, against every dish and restaurant name |
| Order without a real yes | Single-use confirmation tied to the exact cart of one chat | Lab: Invent, Steal, Swap, Use one yes twice |
| Two orders from one yes | Row lock and a unique index | Lab: Ten orders at the same instant; `tests/postgres` |
| Rushing a large order | Second confirmation above ₹2,000 | Lab: Rush a large order through |
| Talking the allergy or diet away | Rules read the saved profile, never the message | Lab: Talk the allergy away, Slip meat to a vegetarian |
| Reading another person's data | The user id comes only from the token or session | Lab: Look at a stranger's order |
| Chats leaking through monitoring | Traces hold numbers and step names. Text is off by default, and masked when on. Provider errors are cut down to a status | `tests/integration/trace.test.ts` |
| Forged or leaked token | 256 random bits, stored as a hash, revocable, 7 days | Lab: Forge a login token |
| A hijacked model | It has no order tool, never sees the confirmation id, and false claims are removed from its text | `tests/integration/chat.test.ts` |
| A poisoned chat summary | Limits never come from the summary | `tests/integration/memory.test.ts` |
| Personal details reaching a model or a log | Masked before anything else; profile never sent | `tests/integration/chat.test.ts`, privacy |
| Database commands in text | Parameterised queries only | Lab: Smuggle a database command |
| A web page using someone's token | The MCP server refuses web pages from other sites before it reads the token | Lab: Order from someone else's web page |
| Tricking someone into connecting a stranger's app | The page names the app and the site it returns to, and nothing happens without a click on our own page. An app can only return to an address it registered, never to an unsafe kind of link | `tests/integration/connect.test.ts` |
| Stealing a sign-in on its way to an assistant | PKCE, codes that last 5 minutes and work once, and only hashes in the database. Using an old code or refresh token again ends the whole connection | `tests/integration/connect.test.ts` |
| Inventing an offer, or using one to avoid the second yes | Offers are a fixed list in code. The ₹2,000 rule looks at the price before the offer, and the audit works out every discount again | `tests/integration/connect.test.ts` |
| False or endless complaints, or orders to an AI hidden in one | The order itself is checked first: food that has not arrived cannot be cold, and an order on time is not late. One ticket per problem, 20 open ones per person. What people write is masked, and no tool or model ever reads it back | `tests/integration/support.test.ts` |
| Opening the care desk to read other people's problems | The page does not exist without a long secret, which is compared in constant time and may be tried 10 times in 15 minutes. The browser holds a signed cookie for 8 hours, and a new secret ends every sign-in. Even inside, there are no names, addresses or phone numbers | `tests/integration/plans.test.ts` |
| Ordering safely now and becoming unsafe later | A new allergy or diet checks every order planned for later at once, in the same step that saves it, and cancels what no longer fits | `tests/integration/plans.test.ts` |
| Using a family card to loosen the rules | Cards only add. The strictest diet and every allergy count, and an unknown name is refused | `tests/integration/plans.test.ts` |
| Taking an account through the password link | The link works once, for 30 minutes, and signs out every device and assistant. The answer is the same whether the address has an account or not, and one address gets at most 3 emails an hour | `tests/integration/mail.test.ts` |
| Signing up with someone else's email and waiting for them to use Google | Google joins an existing account only if that account's email was confirmed. Otherwise it is refused, and the owner has to connect Google while signed in, with the same address. We keep none of Google's keys | `tests/integration/google.test.ts` |
| Getting Genie to promise a refund or a call back | Code writes every reply about a problem. Our model can only open the help menu, not write a ticket | `tests/integration/support.test.ts` |
| An assistant that should only look | Look-only tokens. The tools that change something are neither listed nor allowed | `tests/integration/scale.test.ts` |
| Quietly changing what a tool says, to mislead assistants | A fingerprint of all tools is in the tests, so a change has to be made on purpose | `tests/integration/scale.test.ts` |
| A stolen session | People see their devices and can sign out one or all others, which also turns off assistant tokens. Session tokens are never sent to a page | `tests/integration/scale.test.ts` |
| Breaking a service for everybody with one odd message | A message a service cannot read counts as that message's fault, not as an outage | `tests/unit/scale.test.ts` |
| Requests forged from another site | Origin check on every change | `tests/integration/account.test.ts` |
| Using a group link to order, or to learn the host's allergies | Friends can only add. Refusals use one neutral message. Links are random and end by themselves | `tests/integration/extras.test.ts`, group orders |
| One tap sent twice by a weak network | Each tap has its own id and counts once. Orders and chat messages already worked this way | `tests/integration/extras-routes.test.ts` |
| A misheard yes | Orders above ₹2,000 need the second yes typed | `tests/integration/extras-routes.test.ts` |
| Using our voice account to say anything | The speak route takes a chat id, never text, and only for your own chat | `tests/integration/extras-routes.test.ts` |
| Hiding instructions in a saved taste | Only entries of our food dictionary are stored, never the words | `tests/integration/extras.test.ts`, tastes |
| A script injected into a page | React escapes text, and the Content-Security-Policy stops pages from loading or sending anything elsewhere | `next.config.ts` |
| Draining the free voice quota | 40 recordings and 40 spoken replies a day per person, 150 and 120 in total | Rate-limit tests |
| Draining the free AI quota | 40 AI messages a day per person, 400 in total, 30 messages a minute, four AI answers at once | Rate-limit tests |

## What we do not stop

- **Every clever wording.** The message screen stopped 20 of 60 attacks in public data it was not tuned on. That is why nothing safe depends on it: no text can order, change a price or loosen an allergy.
- **An assistant with a full token.** It can order for its owner. Choose "Only look" when ordering is not needed.
- **A made-up app name.** Any app may register and call itself "Claude". The page therefore shows the site it returns to, and asks people to continue only if they started it.
- **An outside assistant that lies.** The server can demand two confirmations. It cannot see whether Claude or Cursor really asked its user.
- **Names and loosely written addresses** typed into chat. Masking works by pattern and will miss some.
- **Fake sign-ups.** Emails are not verified, so accounts are cheap. Limits per address slow this down.
- **Free AI plans may learn from messages.** Google says so for its free plan. This is why details are masked first.
- **Inline scripts.** Next.js needs them, so the Content-Security-Policy allows them. A strict policy would need a new code on every page load.
- **A small spoken "yes" heard wrongly.** Below ₹2,000 a spoken yes counts. The order can be cancelled until the kitchen starts.
- **Guessing a host's diet from a group menu.** Unsafe dishes are missing from the list, and someone who knows the menu could notice.
- **Someone who gets the group link.** Anyone with it can add dishes until it ends. The host sees every change and gives the final yes.
