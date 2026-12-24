import { replaceToken, revokeTokens } from "@/core/tokens";
import { getDb } from "@/db/client";
import { respond } from "@/server/http";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

/** A token for Claude, Cursor or another assistant. Shown once. */
export const POST = (req: Request) => respond(async () => ({ token: await replaceToken(await getDb(), (await requireCaller(req)).userId) }));

export const DELETE = (req: Request) =>
  respond(async () => {
    await revokeTokens(await getDb(), (await requireCaller(req)).userId);
    return { revoked: true };
  });
