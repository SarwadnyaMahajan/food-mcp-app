import { eq } from "drizzle-orm";
import type { City } from "@/core/constants";
import { DomainError } from "@/core/errors";
import type { Caller } from "@/core/tokens";
import { getDb } from "@/db/client";
import { profiles } from "@/db/schema";
import { getAuth } from "./auth";

/** Browsers send Origin on every POST. A different site's origin means a forged request. */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) {
    throw new DomainError("UNAUTHORIZED", "This request did not come from our site.");
  }
}

export async function requireUser(req: Request): Promise<{ id: string; name: string; email: string }> {
  if (req.method !== "GET") assertSameOrigin(req);
  const session = await (await getAuth()).api.getSession({ headers: req.headers });
  if (!session) throw new DomainError("UNAUTHORIZED", "Please sign in.");
  return session.user;
}

export async function loadProfile(userId: string) {
  const [row] = await (await getDb()).select().from(profiles).where(eq(profiles.userId, userId));
  return row;
}

/** The signed-in user, in the same shape the MCP server uses. */
export async function requireCaller(req: Request): Promise<Caller> {
  const user = await requireUser(req);
  const p = await loadProfile(user.id);
  if (!p) throw new DomainError("PROFILE_MISSING", "Please finish your profile first.");
  return { userId: user.id, profile: { diet: p.diet, allergens: p.allergens, city: p.city as City, budget: p.budget, lat: p.lat, lng: p.lng } };
}
