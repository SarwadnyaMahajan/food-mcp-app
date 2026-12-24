import { inArray } from "drizzle-orm";
import { POST as mcp } from "@/app/mcp/route";
import { runAttacks } from "@/attacks/attacks";
import { DomainError } from "@/core/errors";
import { authenticate, createEvalUser } from "@/core/tokens";
import { getDb } from "@/db/client";
import { users } from "@/db/schema";
import { clientIp, respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";
import { assertSameOrigin } from "@/server/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const allow = createSharedLimiter("lab", 3, 60_000);
const allowTotal = createSharedLimiter("lab-total", 200, 86_400_000);

/** Runs the whole attack list against the real MCP endpoint and streams one result per line. */
export async function POST(req: Request): Promise<Response> {
  try {
    assertSameOrigin(req);
    if (!(await allow(clientIp(req))) || !(await allowTotal("all"))) throw new DomainError("RATE_LIMITED", "The lab is busy.", "Wait a minute and try again.");
  } catch (err) {
    return respond(() => Promise.reject(err));
  }
  const db = await getDb();
  const made: string[] = [];
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (value: unknown) => {
        try { controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`)); } catch {}
      };
      try {
        await runAttacks({
          fetch: mcp,
          newToken: async (profile) => {
            const { token } = await createEvalUser(db, profile);
            made.push((await authenticate(db, `Bearer ${token}`))!.userId);
            return token;
          },
        }, send);
      } finally {
        // The lab removes only the people it created for this run.
        if (made.length) await db.delete(users).where(inArray(users.id, made)).catch(() => console.error("attack lab clean-up failed"));
        try { controller.close(); } catch {}
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
