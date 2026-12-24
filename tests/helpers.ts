import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { importCatalogue } from "@/db/catalogue";
import { connectEmbedded, type Db } from "@/db/client";
import { CITY_CENTRES, type City, type Diet } from "@/core/constants";
import type { Profile } from "@/core/profile";
import { authenticate, createEvalUser, type Caller } from "@/core/tokens";

/** A real Postgres in memory, migrated and loaded with the official dataset. */
export async function seededDb() {
  const connection = await connectEmbedded();
  await connection.migrate();
  await importCatalogue(connection.db);
  return connection;
}

export const profile = (diet: Diet, city: City = "Bengaluru", allergens: string[] = [], budget = 500): Profile => ({
  diet, city, allergens, budget, ...CITY_CENTRES[city],
});

export async function newUser(db: Db, input: object = {}): Promise<Caller & { token: string }> {
  const { token } = await createEvalUser(db, { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500, ...input });
  return { token, ...(await authenticate(db, `Bearer ${token}`))! };
}

export type ToolReply = { isError: boolean; data: Record<string, unknown> & { error?: Record<string, unknown> } };

/** A real MCP client that talks to our route handler over the real wire format. */
export async function mcpClient(handler: (req: Request) => Promise<Response>, token: string, mode: "legacy" | "auto" | { pin: string } = "auto") {
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://twiggy.test/mcp"), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: (url, init) => handler(new Request(url, init)),
    }),
  );
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<ToolReply> => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { type: string; text: string }[])[0]?.text ?? "{}";
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: { code: "BAD_ARGUMENTS", message: text } };
    }
    return { isError: result.isError === true, data };
  };
  return { client, call };
}
