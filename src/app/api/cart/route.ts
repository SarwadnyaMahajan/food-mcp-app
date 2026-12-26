import { z } from "zod";
import { addToCart, viewCart } from "@/core/cart";
import { MAX_QUANTITY } from "@/core/constants";
import { DomainError } from "@/core/errors";
import { myGroup } from "@/core/groups";
import { getDb } from "@/db/client";
import { readJson, respond } from "@/server/http";
import { inChat, requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

const Body = z.object({ chat: z.string().max(64), dish_id: z.string().max(20), quantity: z.number().int().min(0).max(MAX_QUANTITY) });

/** One chat's cart and who added what. The page asks for this while a group order is open. */
export const GET = (req: Request) =>
  respond(async () => {
    const caller = await inChat(await requireCaller(req), new URL(req.url).searchParams.get("chat"));
    const db = await getDb();
    const [cart, group] = await Promise.all([viewCart(db, caller), myGroup(db, caller)]);
    return { cart, group };
  });

/** The + and - buttons in the cart panel. Any change cancels an earlier preview. */
export const POST = (req: Request) =>
  respond(async () => {
    const caller = await requireCaller(req);
    const body = Body.safeParse(await readJson(req));
    if (!body.success) throw new DomainError("INVALID_INPUT", "That quantity is not valid.");
    return addToCart(await getDb(), await inChat(caller, body.data.chat), { dishId: body.data.dish_id, quantity: body.data.quantity, mode: "set" });
  });
