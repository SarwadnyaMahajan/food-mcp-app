import { z } from "zod";
import { DomainError } from "@/core/errors";
import { forgetTastes, listTastes } from "@/core/tastes";
import { getDb } from "@/db/client";
import { readJson, respond } from "@/server/http";
import { requireUser } from "@/server/session";

export const dynamic = "force-dynamic";

const Body = z.object({ id: z.string().min(1).max(80) });

export const DELETE = (req: Request) =>
  respond(async () => {
    const user = await requireUser(req);
    const body = Body.safeParse(await readJson(req));
    if (!body.success) throw new DomainError("INVALID_INPUT", "That is not a saved taste.");
    const db = await getDb();
    await forgetTastes(db, user.id, body.data.id);
    return { tastes: await listTastes(db, user.id) };
  });
