import { suggestNow } from "@/core/suggest";
import { getDb } from "@/db/client";
import { respond } from "@/server/http";
import { requireCaller } from "@/server/session";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => respond(async () => suggestNow(await getDb(), await requireCaller(req)));
