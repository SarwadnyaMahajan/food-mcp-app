import { DomainError } from "@/core/errors";
import { getAuth } from "@/server/auth";
import { clientIp, respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
/** Slows down password guessing. */
const allow = createSharedLimiter("auth", 20, 60_000);

async function handle(req: Request): Promise<Response> {
  if (req.method === "POST" && !(await allow(clientIp(req)))) {
    return respond(() => Promise.reject(new DomainError("RATE_LIMITED", "Too many attempts.", "Wait a minute and try again.")));
  }
  return (await getAuth()).handler(req);
}

export { handle as GET, handle as POST };
