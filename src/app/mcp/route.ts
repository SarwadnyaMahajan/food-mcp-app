import { DomainError } from "@/core/errors";
import { authenticate, type Caller } from "@/core/tokens";
import { getDb } from "@/db/client";
import { serveMcp } from "@/mcp/handler";
import { siteUrl } from "@/server/auth";
import { clientIp, respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const allowUser = createSharedLimiter("mcp-user", 300, 60_000);
const allowFailedLogin = createSharedLimiter("mcp-login", 60, 60_000);

const refuse = (error: DomainError) => respond(() => Promise.reject(error));

/** Assistants send no Origin. A browser always does, so any other website's page is turned away before its token is even read. */
const fromAnotherSite = (req: Request) => {
  const origin = req.headers.get("origin");
  if (!origin || (origin !== "null" && !/^https?:/i.test(origin))) return false; // desktop apps use their own schemes
  return !URL.canParse(origin) || ![new URL(siteUrl()).host, req.headers.get("x-forwarded-host") ?? req.headers.get("host")].includes(new URL(origin).host);
};

async function handle(req: Request): Promise<Response> {
  if (fromAnotherSite(req)) return refuse(new DomainError("FORBIDDEN", "Web pages from other sites may not use this server."));
  let caller: Caller | null;
  try {
    caller = await authenticate(await getDb(), req.headers.get("authorization"));
  } catch (err) {
    return respond(() => Promise.reject(err));
  }
  if (!caller) {
    if (!(await allowFailedLogin(clientIp(req)))) return refuse(new DomainError("RATE_LIMITED", "Too many failed attempts.", "Wait a minute and try again."));
    const res = await refuse(new DomainError("UNAUTHORIZED", "A valid bearer token is required.", "Get one from POST /api/eval/token."));
    // This is how Claude and others find out where to sign someone in.
    res.headers.set("www-authenticate", `Bearer resource_metadata="${siteUrl()}/.well-known/oauth-protected-resource/mcp"`);
    return res;
  }
  if (!(await allowUser(caller.userId))) return refuse(new DomainError("RATE_LIMITED", "Too many requests.", "Wait a minute and try again."));
  return serveMcp(req, caller);
}

export { handle as GET, handle as POST, handle as DELETE };
