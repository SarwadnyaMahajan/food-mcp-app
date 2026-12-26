# Runbook

Start with these two. `/api/health` says the app is running. `/api/ready` says the database and catalogue are too.

| Symptom | Check | Do |
|---|---|---|
| Genie sounds stiff, and steps say "no AI used" for unusual messages | Vercel logs for `"source":"llm"` and its status | 429: quota is used up. Wait a minute, or until the next day. 401 or 403: replace that key and redeploy. Ordering keeps working meanwhile |
| Replies take over 10 seconds | Same logs: a model timing out | Set `GEMINI_MODEL` to another model and redeploy |
| Something must stop now | | `npm run switch -- orders off`, or `ai`, or `voice`. Works within 15 seconds. `npm run switch` shows the state, and `on` turns it back. Carts and confirmations are kept. Without Redis, set `TWIGGY_OFF=orders` in Vercel and redeploy |
| People see "You are number 3 in line" | Is this a busy hour, or are the models slow? | Normal in a rush. The line is set in `src/app/api/chat/route.ts`: raise `slots` only with a larger AI plan |
| "Very busy" replies, status 503 | Neon console, connections | Too many at once for the database. It passes by itself. If it stays, raise the plan or `max` in `src/db/client.ts` |
| Logs with `"source":"guard"` | Which `signs`, and how often for one chat | Someone is trying to steer the AI. Nothing to do: code answered. Many from one chat: read the threat model |
| `/api/ready` fails | Neon status and the `DATABASE_URL` setting | Neon wakes from sleep by itself within seconds. If not, check its console |
| The microphone is missing | Is `ELEVENLABS_API_KEY` set in Vercel? | Add it and redeploy |
| "Voice is not available right now" | Logs for `"source":"voice"` and its status | 401: the key is wrong or the monthly credits are used up. 429: too many at once, wait a minute. Typing keeps working |
| One reply was slow or odd | LangSmith, the trace with that chat id under `thread_id` | It shows which tool or model took the time |
| No traces in LangSmith | Logs for `"source":"langsmith"` and its status | None: set `LANGSMITH_API_KEY` and redeploy. 401 or 403: wrong key, or an EU account without `LANGSMITH_ENDPOINT`. 429: the monthly allowance is used up. Each server tries again after an hour. Replies are not affected |
| Logs with `"source":"redis"` | Upstash console | Nothing urgent: each server counts for itself |
| "Your connection is slow. Still trying." | Does it happen on another network too? | Usually the visitor's network dropped a connection without telling the browser. The page tries again by itself, which can take about 20 seconds. If many people report it, check Vercel's status page |
| Everyone was signed out | `BETTER_AUTH_SECRET` or `DATABASE_URL` changed | Expected once after a change |
| A bad release | `npm run attack` and the audit table on `/docs/attack-lab` | Vercel, Deployments, previous one, Promote. Database changes only ever add, so older code still runs |
| The audit shows a number above zero | Read `src/audit/audit.ts` for the exact rule | Treat as serious. Roll back first, then find the order |

## Clean-up

The first chat of each day removes chats unused for 30 days, expired sessions, unused confirmations, sign-ins of assistants that have run out, and test users whose token has run out. Confirmations that led to an order stay, because the safety audit needs them. If it fails, the log says `"source":"cleanup"` and it tries again the next day.

## Release

1. `npm run check`, then `npm run build`. After a change to the server or the database code, also `npm run load`.
2. `npm run db:migrate` if there is a new file in `drizzle/`. Do this before pushing.
3. Push to `main`. GitHub checks it and Vercel deploys it.
4. `npm run attack` against the live site.
