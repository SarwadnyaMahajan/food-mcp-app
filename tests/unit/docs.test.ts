import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { inputs } from "@/mcp/schemas";
import { toolDocs } from "@/mcp/server";
import { DOC_PAGES } from "@/ui/docs";

it("documents every tool and every setting an assistant can send", () => {
  const tools = toolDocs();
  expect(tools.map((t) => t.name)).toEqual(Object.keys(inputs));
  for (const t of tools) expect(t.inputs.map((i) => i.name)).toEqual(Object.keys(inputs[t.name].shape));
  expect(tools.flatMap((t) => t.inputs).filter((i) => /undefined|object/.test(i.type))).toEqual([]);
});
it("has a page behind every line of the menu", () => {
  for (const { href } of DOC_PAGES) expect(existsSync(`src/app${href}/page.tsx`), href).toBe(true);
});
