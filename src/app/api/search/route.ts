import { z } from "zod";
import { DomainError } from "@/core/errors";
import { searchRestaurants } from "@/core/search";
import { authenticate } from "@/core/tokens";
import { getDb } from "@/db/client";
import { clientIp, respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

const allow = createSharedLimiter("search", 300, 60_000);
const allowFailedLogin = createSharedLimiter("search-login", 60, 60_000);

const number = (max: number) => z.coerce.number().min(0).max(max).optional();
const Params = z.object({
  query: z.string().max(200).optional(),
  cuisine: z.string().max(60).optional(),
  veg_only: z.enum(["true", "false"]).optional(),
  max_price: number(100_000),
  min_rating: number(5),
  max_eta_minutes: number(600),
  min_spice: number(5),
  max_spice: number(5),
  exclude_allergens: z.string().max(200).optional(),
});

export const GET = (req: Request) =>
  respond(async () => {
    const db = await getDb();
    const caller = await authenticate(db, req.headers.get("authorization"));
    if (!(await (caller ? allow(caller.userId) : allowFailedLogin(clientIp(req))))) throw new DomainError("RATE_LIMITED", "Too many requests.", "Wait a minute and try again.");
    if (!caller) throw new DomainError("UNAUTHORIZED", "A valid bearer token is required.", "Get one from POST /api/eval/token.");
    const parsed = Params.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new DomainError("INVALID_INPUT", `${issue?.path.join(".")}: ${issue?.message}`);
    }
    const p = parsed.data;
    return searchRestaurants(db, caller.profile, {
      query: p.query, cuisine: p.cuisine, vegOnly: p.veg_only === "true", maxPrice: p.max_price, minRating: p.min_rating,
      maxEtaMinutes: p.max_eta_minutes, minSpice: p.min_spice, maxSpice: p.max_spice,
      excludeAllergens: p.exclude_allergens?.split(","),
    });
  });
