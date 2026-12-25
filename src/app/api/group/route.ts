import { startGroup, stopGroup } from "@/core/groups";
import { DomainError } from "@/core/errors";
import { getDb } from "@/db/client";
import { respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

const allowStart = createSharedLimiter("group-start", 10, 3_600_000);

/** Starts a group order and returns its code. An earlier link of the same host stops working. */
export const POST = (req: Request) =>
  respond(async () => {
    const caller = await requireCaller(req);
    if (!(await allowStart(caller.userId))) throw new DomainError("RATE_LIMITED", "You have started many group orders.", "Try again in an hour.");
    return startGroup(await getDb(), caller);
  });

export const DELETE = (req: Request) =>
  respond(async () => {
    await stopGroup(await getDb(), await requireCaller(req));
    return { stopped: true };
  });
