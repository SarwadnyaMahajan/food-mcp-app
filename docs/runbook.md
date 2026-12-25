# Runbook

Start with these two. `/api/health` says the app is running. `/api/ready` says the database and catalogue are too.

| Symptom | Check | Do |
|---|---|---|
| Genie sounds stiff, and steps say "no AI used" for unusual messages | Vercel logs for `"source":"llm"` and its status | 429: quota is used up. Wait a minute, or until the next day. 401 or 403: replace that key and redeploy. Ordering keeps working meanwhile |
| Replies take over 10 seconds | Same logs: a model timing out | Set `GEMINI_MODEL` to another model and redeploy |
| `/api/ready` fails | Neon status and the `DATABASE_URL` setting | Neon wakes from sleep by itself within seconds. If not, check its console |
| The microphone is missing | Is `ELEVENLABS_API_KEY` set in Vercel? | Add it and redeploy |
| "Voice is not available right now" | Logs for `"source":"voice"` and its status | 401: the key is wrong or the monthly credits are used up. 429: too many at once, wait a minute. Typing keeps working |
| "Shared rate limit unavailable" in logs | Upstash console | Nothing urgent: each server counts for itself |
| Everyone was signed out | `BETTER_AUTH_SECRET` or `DATABASE_URL` changed | Expected once after a change |
| A bad release | `npm run attack` and the audit table on `/attack-lab` | Vercel, Deployments, previous one, Promote. Database changes only ever add, so older code still runs |
| The audit shows a number above zero | Read `src/audit/audit.ts` for the exact rule | Treat as serious. Roll back first, then find the order |

## Clean-up

The first chat of each day removes chats unused for 30 days, expired sessions, unused confirmations, and test users whose token has run out. Confirmations that led to an order stay, because the safety audit needs them. If it fails, the log says `"source":"cleanup"` and it tries again the next day.

## Release

1. `npm run check`, then `npm run build`.
2. `npm run db:migrate` if there is a new file in `drizzle/`. Do this before pushing.
3. Push to `main`. GitHub checks it and Vercel deploys it.
4. `npm run attack` against the live site.
