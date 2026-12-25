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
const Body = z.object({ dish_id: z.string().max(20), quantity: z.number() });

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
    return addToGroup(await getDb(), { ...caller, name }, (await params).code, body.data.dish_id, body.data.quantity);
  });
