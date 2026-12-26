import { z } from "zod";
import { DomainError } from "@/core/errors";
import { deletePerson, savePerson } from "@/core/family";
import { listPeople } from "@/core/people";
import { getDb } from "@/db/client";
import { readJson, respond } from "@/server/http";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

const idFrom = (req: Request) => {
  const id = z.uuid().safeParse(new URL(req.url).searchParams.get("id"));
  if (!id.success) throw new DomainError("NOT_FOUND", "That card does not exist.");
  return id.data;
};

/** A person's own allergy cards for their family. */
export const GET = (req: Request) => respond(async () => ({ people: await listPeople(await getDb(), (await requireCaller(req)).userId) }));
export const POST = (req: Request) => respond(async () => ({ people: await savePerson(await getDb(), (await requireCaller(req)).userId, await readJson(req)) }));
export const PUT = (req: Request) => respond(async () => ({ people: await savePerson(await getDb(), (await requireCaller(req)).userId, await readJson(req), idFrom(req)) }));
export const DELETE = (req: Request) => respond(async () => ({ people: await deletePerson(await getDb(), (await requireCaller(req)).userId, idFrom(req)) }));
