import { z } from "zod";
import { deleteAddress, listAddresses, saveAddress } from "@/core/addresses";
import { DomainError } from "@/core/errors";
import { getDb } from "@/db/client";
import { readJson, respond } from "@/server/http";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

const idFrom = (req: Request) => {
  const id = z.uuid().safeParse(new URL(req.url).searchParams.get("id"));
  if (!id.success) throw new DomainError("NOT_FOUND", "That address does not exist.");
  return id.data;
};

/** A person's own saved addresses, for our own pages. Assistants only ever see their names. */
export const GET = (req: Request) =>
  respond(async () => {
    const { userId } = await requireCaller(req);
    return { addresses: await listAddresses(await getDb(), userId) };
  });

export const POST = (req: Request) =>
  respond(async () => {
    const { userId } = await requireCaller(req);
    return { addresses: await saveAddress(await getDb(), userId, await readJson(req)) };
  });

export const PUT = (req: Request) =>
  respond(async () => {
    const { userId } = await requireCaller(req);
    return { addresses: await saveAddress(await getDb(), userId, await readJson(req), idFrom(req)) };
  });

export const DELETE = (req: Request) =>
  respond(async () => {
    const { userId } = await requireCaller(req);
    return { addresses: await deleteAddress(await getDb(), userId, idFrom(req)) };
  });
