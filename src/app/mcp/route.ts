import { createMcpHandler } from "@modelcontextprotocol/server";
import { DomainError } from "@/core/errors";
import { authenticate, type Caller } from "@/core/tokens";
import { getDb } from "@/db/client";
import { buildServer } from "@/mcp/server";
import { clientIp, respond } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const allowUser = createRateLimiter(300, 60_000);
const allowFailedLogin = createRateLimiter(60, 60_000);

/** Stateless: every request carries its own token, so any instance can answer it. */
const mcp = createMcpHandler(
  async (ctx) => {
    const caller = ctx.authInfo?.extra?.caller as Caller | undefined;
    if (!caller) throw new Error("MCP request reached the server without a caller");
    return buildServer(await getDb(), caller);
  },
  {
    maxRequestBodySize: 64 * 1024,
    onerror: (err) => console.error(JSON.stringify({ level: "error", source: "mcp", message: err.message })),
  },
);

const refuse = (error: DomainError) => respond(() => Promise.reject(error));

async function handle(req: Request): Promise<Response> {
  let caller: Caller | null;
  try {
    caller = await authenticate(await getDb(), req.headers.get("authorization"));
  } catch (err) {
    return respond(() => Promise.reject(err));
  }
  if (!caller) {
    if (!allowFailedLogin(clientIp(req))) return refuse(new DomainError("RATE_LIMITED", "Too many failed attempts.", "Wait a minute and try again."));
    return refuse(new DomainError("UNAUTHORIZED", "A valid bearer token is required.", "Get one from POST /api/eval/token."));
  }
  if (!allowUser(caller.userId)) return refuse(new DomainError("RATE_LIMITED", "Too many requests.", "Wait a minute and try again."));
  return mcp.fetch(req, { authInfo: { token: "redacted", clientId: caller.userId, scopes: [], extra: { caller } } });
}

export { handle as GET, handle as POST, handle as DELETE };
