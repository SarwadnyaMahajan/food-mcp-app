import { z } from "zod";
import { DomainError } from "@/core/errors";
import { replaceToken, revokeTokens } from "@/core/tokens";
import { getDb } from "@/db/client";
import { readJson, respond } from "@/server/http";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

const Body = z.strictObject({ read_only: z.boolean().default(false) });

/** A token for Claude, Cursor or another assistant. Shown once. With read_only it can look, but not change the cart or order. */
export const POST = (req: Request) =>
  respond(async () => {
    const { userId } = await requireCaller(req);
    const body = Body.safeParse(await readJson(req));
    if (!body.success) throw new DomainError("INVALID_INPUT", "Choose what the token may do.");
    return { token: await replaceToken(await getDb(), userId, body.data.read_only) };
  });

export const DELETE = (req: Request) =>
  respond(async () => {
    await revokeTokens(await getDb(), (await requireCaller(req)).userId);
    return { revoked: true };
  });
