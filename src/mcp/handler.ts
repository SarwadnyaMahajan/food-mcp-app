import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Caller } from "@/core/tokens";
import { getDb } from "@/db/client";
import { buildServer } from "./server";

/** Stateless: every request carries its own caller, so any instance can answer it. */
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

/** The caller must already be authenticated. Genie uses this too, so it gets exactly the same tools and rules. */
export const serveMcp = (req: Request, caller: Caller): Promise<Response> =>
  mcp.fetch(req, { authInfo: { token: "redacted", clientId: caller.userId, scopes: caller.readOnly ? ["look"] : ["look", "order"], extra: { caller } } });
