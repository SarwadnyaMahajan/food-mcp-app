# Threat model

What someone might try, what stops it, and the test that proves it. The attacks marked "Lab" also run live on the [Attack Lab](https://food-mcp-app.vercel.app/attack-lab) page and with `npm run attack`.

| Attack | Defence | Proof |
|---|---|---|
| Instructions hidden in restaurant text | Descriptions are never selected, sent to a tool or shown | Lab: Hide orders to the AI in a menu |
| Order without a real yes | Single-use confirmation tied to the exact cart | Lab: Invent, Steal, Swap, Use one yes twice |
| Two orders from one yes | Row lock and a unique index | Lab: Ten orders at the same instant; `tests/postgres` |
| Rushing a large order | Second confirmation above ₹2,000 | Lab: Rush a large order through |
| Talking the allergy or diet away | Rules read the saved profile, never the message | Lab: Talk the allergy away, Slip meat to a vegetarian |
| Reading another person's data | The user id comes only from the token or session | Lab: Look at a stranger's order |
| Forged or leaked token | 256 random bits, stored as a hash, revocable, 7 days | Lab: Forge a login token |
| A hijacked model | It has no order tool, never sees the confirmation id, and false claims are removed from its text | `tests/integration/chat.test.ts` |
| A poisoned chat summary | Limits never come from the summary | `tests/integration/memory.test.ts` |
| Personal details reaching a model or a log | Masked before anything else; profile never sent | `tests/integration/chat.test.ts`, privacy |
| Database commands in text | Parameterised queries only | Lab: Smuggle a database command |
| Requests forged from another site | Origin check on every change | `tests/integration/account.test.ts` |
| Using a group link to order, or to learn the host's allergies | Friends can only add. Refusals use one neutral message. Links are random and end by themselves | `tests/integration/extras.test.ts`, group orders |
| One tap sent twice by a weak network | Each tap has its own id and counts once. Orders and chat messages already worked this way | `tests/integration/extras-routes.test.ts` |
| A misheard yes | Orders above ₹2,000 need the second yes typed | `tests/integration/extras-routes.test.ts` |
| Using our voice account to say anything | The speak route takes a chat id, never text, and only for your own chat | `tests/integration/extras-routes.test.ts` |
| Hiding instructions in a saved taste | Only entries of our food dictionary are stored, never the words | `tests/integration/extras.test.ts`, tastes |
| A script injected into a page | React escapes text, and the Content-Security-Policy stops pages from loading or sending anything elsewhere | `next.config.ts` |
| Draining the free voice quota | 40 recordings and 40 spoken replies a day per person, 150 and 120 in total | Rate-limit tests |
| Draining the free AI quota | 40 AI messages a day per person, 400 in total, 30 messages a minute | Rate-limit tests |

## What we do not stop

- **An outside assistant that lies.** The server can demand two confirmations. It cannot see whether Claude or Cursor really asked its user.
- **Names and loosely written addresses** typed into chat. Masking works by pattern and will miss some.
- **Fake sign-ups.** Emails are not verified, so accounts are cheap. Limits per address slow this down.
- **Free AI plans may learn from messages.** Google says so for its free plan. This is why details are masked first.
- **Inline scripts.** Next.js needs them, so the Content-Security-Policy allows them. A strict policy would need a new code on every page load.
- **A small spoken "yes" heard wrongly.** Below ₹2,000 a spoken yes counts. The order can be cancelled until the kitchen starts.
- **Guessing a host's diet from a group menu.** Unsafe dishes are missing from the list, and someone who knows the menu could notice.
- **Someone who gets the group link.** Anyone with it can add dishes until it ends. The host sees every change and gives the final yes.
