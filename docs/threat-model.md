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
| Draining the free AI quota | 40 AI messages a day per person, 400 in total, 30 messages a minute | Rate-limit tests |

## What we do not stop

- **An outside assistant that lies.** The server can demand two confirmations. It cannot see whether Claude or Cursor really asked its user.
- **Names and loosely written addresses** typed into chat. Masking works by pattern and will miss some.
- **Fake sign-ups.** Emails are not verified, so accounts are cheap. Limits per address slow this down.
- **Free AI plans may learn from messages.** Google says so for its free plan. This is why details are masked first.
- **No Content-Security-Policy yet.** React escapes all text, but a strict policy would add a second layer.
