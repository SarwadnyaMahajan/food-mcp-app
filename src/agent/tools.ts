import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { z } from "zod";
import type { Caller } from "@/core/tokens";
import { serveMcp } from "@/mcp/handler";
import type { inputs, outputs, ToolName } from "@/mcp/schemas";

export type ToolError = { code: string; message: string; next_step?: string; confirmation_id?: string; total?: number; order_id?: string; status?: string };
export type ToolResult<T extends ToolName> = { ok: true; data: z.output<(typeof outputs)[T]> } | { ok: false; error: ToolError };
export type CallTool = <T extends ToolName>(name: T, args: z.input<(typeof inputs)[T]>) => Promise<ToolResult<T>>;

/** Genie is an ordinary MCP client of our own server. It has no private route around the rules. */
export async function connectTools(caller: Caller): Promise<{ call: CallTool; close: () => Promise<void> }> {
  const client = new Client({ name: "genie", version: "1.0.0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
  // Same process, so there is no network hop and no token to leak.
  await client.connect(new StreamableHTTPClientTransport(new URL("http://twiggy.internal/mcp"), { fetch: (url, init) => serveMcp(new Request(url, init), caller) }));
  const call: CallTool = async (name, args) => {
    const result = await client.callTool({ name, arguments: args as Record<string, unknown> }, { timeout: 15_000 });
    if (!result.isError) return { ok: true, data: result.structuredContent as never };
    const text = (result.content as { text?: string }[])[0]?.text ?? "";
    try {
      return { ok: false, error: (JSON.parse(text) as { error: ToolError }).error };
    } catch {
      return { ok: false, error: { code: "INVALID_INPUT", message: "That request was not valid." } };
    }
  };
  return { call, close: () => client.close() };
}
