import { count } from "drizzle-orm";
import { getDb } from "@/db/client";
import { dishes } from "@/db/schema";

export const dynamic = "force-dynamic";

/** The app can serve orders: the database answers and the catalogue is loaded. */
export async function GET() {
  try {
    const [row] = await (await getDb()).select({ n: count() }).from(dishes);
    if (row && row.n > 0) return Response.json({ status: "ready" });
  } catch (err) {
    console.error("readiness check failed:", err instanceof Error ? err.message : "unknown");
  }
  return Response.json({ status: "not_ready" }, { status: 503 });
}
