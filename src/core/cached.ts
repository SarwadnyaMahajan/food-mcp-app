import type { Db } from "@/db/client";

/**
 * Keeps a slow-changing list in this server's memory for a short time, so a busy site does not read it for every message.
 * People who ask at the same moment share one read. Never used for anything that decides what is safe, priced or ordered.
 */
export function cached<T>(keepMs: number, load: (db: Db, key: string) => Promise<T>) {
  const stores = new WeakMap<Db, Map<string, { until: number; value: Promise<T> }>>();
  return (db: Db, key = ""): Promise<T> => {
    let store = stores.get(db);
    if (!store) stores.set(db, (store = new Map()));
    const hit = store.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = load(db, key);
    store.set(key, { until: Date.now() + keepMs, value });
    // A failed read is not kept.
    value.catch(() => { if (store.get(key)?.value === value) store.delete(key); });
    return value;
  };
}
