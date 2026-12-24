import { DomainError } from "@/core/errors";
import { authenticate, type Caller } from "@/core/tokens";
import { getDb } from "@/db/client";
import { serveMcp } from "@/mcp/handler";
import { clientIp, respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const allowUser = createSharedLimiter("mcp-user", 300, 60_000);
const allowFailedLogin = createSharedLimiter("mcp-login", 60, 60_000);

const refuse = (error: DomainError) => respond(() => Promise.reject(error));

async function handle(req: Request): Promise<Response> {
  let caller: Caller | null;
  try {
    caller = await authenticate(await getDb(), req.headers.get("authorization"));
  } catch (err) {
    return respond(() => Promise.reject(err));
  }
  if (!caller) {
    if (!(await allowFailedLogin(clientIp(req)))) return refuse(new DomainError("RATE_LIMITED", "Too many failed attempts.", "Wait a minute and try again."));
    return refuse(new DomainError("UNAUTHORIZED", "A valid bearer token is required.", "Get one from POST /api/eval/token."));
  }
  if (!(await allowUser(caller.userId))) return refuse(new DomainError("RATE_LIMITED", "Too many requests.", "Wait a minute and try again."));
  return serveMcp(req, caller);
}

export { handle as GET, handle as POST, handle as DELETE };
