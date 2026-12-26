import { parseOwnProfile } from "@/core/profile";
import { cancelUnsafe } from "@/core/orders";
import { getDb } from "@/db/client";
import { profiles } from "@/db/schema";
import { readJson, respond } from "@/server/http";
import { loadProfile, requireUser } from "@/server/session";

export const dynamic = "force-dynamic";

export const GET = (req: Request) =>
  respond(async () => {
    const user = await requireUser(req);
    const p = await loadProfile(user.id);
    return {
      name: user.name,
      profile: p ? { diet: p.diet, allergens: p.allergens, city: p.city, budget: p.budget, address: p.address, address_label: p.addressLabel } : null,
    };
  });

export const PUT = (req: Request) =>
  respond(async () => {
    const user = await requireUser(req);
    const profile = parseOwnProfile(await readJson(req));
    await (await getDb()).transaction(async (tx) => {
      await tx.insert(profiles).values({ userId: user.id, ...profile }).onConflictDoUpdate({ target: profiles.userId, set: profile });
      // A new diet or allergy also counts for orders planned for later.
      await cancelUnsafe(tx, user.id);
    });
    return { saved: true };
  });
