import { exchange } from "@/core/oauth";
import { getDb } from "@/db/client";
import { readBytes } from "@/server/http";
import { mcpUrl, oauthRespond } from "@/server/oauth";
import { createSharedLimiter } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
const allow = createSharedLimiter("oauth-token", 120, 60_000);

export const POST = (req: Request) =>
  oauthRespond(req, allow, async () => {
    const text = (await readBytes(req, 8_000)).toString("utf8");
    return exchange(await getDb(), Object.fromEntries(new URLSearchParams(text)), mcpUrl());
  });
