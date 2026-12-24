# Twiggy Genie

Food ordering that works in our own chat and in any MCP assistant. The AI suggests; code decides.

> In progress. Day 1 is built: catalogue, safety rules, search and the eval token. The MCP server, cart and orders come next.

## Run it locally

Needs Node 22 or newer. Everything installs inside this folder. No accounts or keys are needed: without `DATABASE_URL`, the app uses an embedded Postgres in `.local/`. To use Neon instead, copy `.env.example` to `.env` and set it.

```bash
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

Stop the dev server before running a `db:` command, because the embedded database allows one process at a time.

## Get a test token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Send it as `Authorization: Bearer <token>`. Tokens last 7 days.

## Check it

```bash
npm run check   # types, lint, and every test
```

## How delivery time is estimated

Longest preparation time in the order, plus straight-line distance at 25 km/h, rounded up.
