import { z } from "zod";
import { DomainError } from "@/core/errors";
import { addToGroup, viewGroup } from "@/core/groups";
import { getDb } from "@/db/client";
import { readJson, respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";
import { requireCaller, requireUser } from "@/server/session";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ code: string }> };
const allowView = createSharedLimiter("group-view", 40, 60_000);
const allowAdd = createSharedLimiter("group-add", 10, 60_000);
const tooFast = () => new DomainError("RATE_LIMITED", "That was too fast.", "Wait a minute and try again.");
/** True only the first time. A phone on a weak network sends the same tap twice, and that must not add two dishes. */
const isNew = createSharedLimiter("group-add-once", 1, 3_600_000);
const Body = z.object({ dish_id: z.string().max(20), quantity: z.number(), tap_id: z.string().min(8).max(64).optional() });

export const GET = (req: Request, { params }: Params) =>
  respond(async () => {
    const caller = await requireCaller(req);
    if (!(await allowView(caller.userId))) throw tooFast();
    return viewGroup(await getDb(), caller, (await params).code);
  });

export const POST = (req: Request, { params }: Params) =>
  respond(async () => {
    const caller = await requireCaller(req);
    const { name } = await requireUser(req);
    if (!(await allowAdd(caller.userId))) throw tooFast();
    const body = Body.safeParse(await readJson(req));
    if (!body.success) throw new DomainError("INVALID_INPUT", "That dish is not valid.");
    const { tap_id } = body.data;
    if (tap_id && !(await isNew(`${caller.userId}:${tap_id}`))) return viewGroup(await getDb(), caller, (await params).code);
    return addToGroup(await getDb(), { ...caller, name }, (await params).code, body.data.dish_id, body.data.quantity);
  });
