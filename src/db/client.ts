import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/** Works with Neon in production and embedded Postgres in development and tests. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const LOCAL_DB_DIR = ".local/pglite";
export const MIGRATIONS_DIR = "drizzle";

export type Connection = { db: Db; migrate: () => Promise<void>; close: () => Promise<void> };

export async function connectPostgres(url: string): Promise<Connection> {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  // Always verify the server certificate, whatever a future driver version makes "require" mean.
  const strictUrl = url.replace(/([?&]sslmode=)(prefer|require|verify-ca)\b/, "$1verify-full");
  // query_timeout is counted on our side, so a connection that died while the server slept cannot hang a request.
  const pool = new Pool({ connectionString: strictUrl, max: 5, connectionTimeoutMillis: 5_000, statement_timeout: 10_000, query_timeout: 12_000, keepAlive: true });
  // An idle connection dropping (Neon going to sleep) must not crash the process.
  pool.on("error", (err) => console.error("idle database connection error:", err.message));
  const db = drizzle(pool, { schema });
  return {
    db,
    migrate: async () => (await import("drizzle-orm/node-postgres/migrator")).migrate(db, { migrationsFolder: MIGRATIONS_DIR }),
    close: () => pool.end(),
  };
}

export async function connectEmbedded(dataDir?: string): Promise<Connection> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  if (dataDir) (await import("node:fs")).mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzle(client, { schema });
  return {
    db,
    migrate: async () => (await import("drizzle-orm/pglite/migrator")).migrate(db, { migrationsFolder: MIGRATIONS_DIR }),
    close: () => client.close(),
  };
}

export async function connect(): Promise<Connection> {
  const url = process.env.DATABASE_URL;
  if (url) return connectPostgres(url);
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  return connectEmbedded(LOCAL_DB_DIR);
}

// Next.js reloads modules in development, so the connection is kept on globalThis.
const store = globalThis as typeof globalThis & { __twiggyDb?: Promise<Connection> };

export async function getDb(): Promise<Db> {
  store.__twiggyDb ??= connect().catch((err) => {
    store.__twiggyDb = undefined;
    throw err;
  });
  return (await store.__twiggyDb).db;
}
