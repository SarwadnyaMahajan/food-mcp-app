import { registerClient } from "@/core/oauth";
import { getDb } from "@/db/client";
import { readJson } from "@/server/http";
import { oauthRespond } from "@/server/oauth";
import { createSharedLimiter } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
const allow = createSharedLimiter("oauth-register", 30, 60_000);

export const POST = (req: Request) => oauthRespond(req, allow, async () => registerClient(await getDb(), await readJson(req)), 201);
