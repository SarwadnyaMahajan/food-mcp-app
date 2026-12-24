export const dynamic = "force-dynamic";

/** The process is up. Does not touch the database. */
export const GET = () => Response.json({ status: "ok" });
