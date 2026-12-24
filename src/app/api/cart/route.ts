import { z } from "zod";
import { addToCart } from "@/core/cart";
import { MAX_QUANTITY } from "@/core/constants";
import { DomainError } from "@/core/errors";
import { getDb } from "@/db/client";
import { readJson, respond } from "@/server/http";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

const Body = z.object({ dish_id: z.string().max(20), quantity: z.number().int().min(0).max(MAX_QUANTITY) });

/** The + and - buttons in the cart panel. Any change cancels an earlier preview. */
export const POST = (req: Request) =>
  respond(async () => {
    const caller = await requireCaller(req);
    const body = Body.safeParse(await readJson(req));
    if (!body.success) throw new DomainError("INVALID_INPUT", "That quantity is not valid.");
    return addToCart(await getDb(), caller, { dishId: body.data.dish_id, quantity: body.data.quantity, mode: "set" });
  });
