import { getDb } from "@/db/client";
import { auditOrders, type Audit } from "./audit";

const MAX_AGE_MS = 60_000;
let last: { audit: Promise<Audit>; until: number } | undefined;

/** The page is public, so the audit runs at most once a minute per server. */
export function cachedAudit(now = Date.now()): Promise<Audit> {
  if (!last || last.until <= now) {
    const audit = getDb().then(auditOrders);
    last = { audit, until: now + MAX_AGE_MS };
    audit.catch(() => (last = undefined));
  }
  return last.audit;
}
