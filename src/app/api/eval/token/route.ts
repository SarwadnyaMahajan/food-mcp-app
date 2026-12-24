import { DomainError } from "@/core/errors";
import { createEvalUser } from "@/core/tokens";
import { getDb } from "@/db/client";
import { clientIp, readJson, respond } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
const allow = createRateLimiter(60, 60_000);

export const POST = (req: Request) =>
  respond(async () => {
    if (!allow(clientIp(req))) throw new DomainError("RATE_LIMITED", "Too many tokens requested.", "Wait a minute and try again.");
    return createEvalUser(await getDb(), await readJson(req));
  });
