import { msToNextStep, trackOrder } from "@/core/orders";
import { getDb } from "@/db/client";
import { respond } from "@/server/http";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The next step is known in advance, so the database is asked when it is due. In between, only a cancellation can change anything. */
const LONGEST_MS = 15_000;
const SHORTEST_MS = 250;
/** An order planned for later has no news until then, so no connection stays open for it. */
const TOO_EARLY_MS = 5 * 60_000;

/** Pushes each status change until the order is finished or the browser leaves. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  let first: Awaited<ReturnType<typeof trackOrder>>;
  let caller: Awaited<ReturnType<typeof requireCaller>>;
  const db = await getDb();
  try {
    caller = await requireCaller(req);
    first = await trackOrder(db, caller, id);
  } catch (err) {
    return respond(() => Promise.reject(err));
  }

  // 204 tells the browser not to reconnect. The page opens a new stream when the kitchen is about to start.
  if ((msToNextStep(first) ?? 0) > TOO_EARLY_MS) return new Response(null, { status: 204 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let order = first;
      const send = () => controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
      try {
        send();
        while (order.status !== "DELIVERED" && order.status !== "CANCELLED" && !req.signal.aborted) {
          await new Promise((r) => setTimeout(r, Math.min(Math.max((msToNextStep(order) ?? 0) + 50, SHORTEST_MS), LONGEST_MS)));
          if (req.signal.aborted) break;
          const next = await trackOrder(db, caller, id);
          const changed = next.status !== order.status;
          order = next;
          if (changed) send();
        }
        controller.close();
      } catch {
        // The browser left or the database blinked. EventSource reconnects by itself.
        try { controller.close(); } catch {}
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
