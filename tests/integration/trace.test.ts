import { gunzipSync, zstdDecompressSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { chat } from "@/agent/chat";
import type { Connection, Db } from "@/db/client";
import { createBreaker } from "@/server/breaker";
import { forgetTraceTrouble, startTrace } from "@/server/trace";
import { newUser, seededDb } from "../helpers";
import { apiError, scripted } from "../helpers-model";

let connection: Connection;
let db: Db;
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());
beforeEach(forgetTraceTrouble);

/** Plays LangSmith and keeps everything it was sent. */
function langsmith(status = 202) {
  const got: { url: string; body: string }[] = [];
  const send = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url);
    let body = "";
    if (init?.body) {
      const raw = Buffer.from(await new Response(init.body).arrayBuffer());
      body = (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw.readUInt32LE(0) === 0xfd2fb528 ? zstdDecompressSync(raw) : raw).toString();
    }
    got.push({ url: path, body });
    return path.endsWith("/info") ? Response.json({}) : Response.json({}, { status });
  }) as typeof fetch;
  return { send, got, all: () => got.map((g) => g.body).join("\n") };
}
const KEY = { LANGSMITH_API_KEY: "test-key" };

async function traced(text: string, env: Record<string, string>, providers = [scripted(["Try a warm bowl of khichdi."]).provider], server = langsmith()) {
  const user = await newUser(db, { diet: "veg", allergens: ["peanut"] });
  const trace = startTrace("genie-message", env, server.send);
  const events: { type: string; conversationId?: string }[] = [];
  await chat(db, user, { text, clientMessageId: `trace-${Math.random()}` }, { providers, breaker: createBreaker(), mayUseModel: async () => true, trace }, (e) => events.push(e as never));
  await trace?.send();
  return { server, user, id: events[0]!.conversationId!, trace, events };
}
const quietly = async <T>(work: () => Promise<T>) => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  try { return { value: await work(), logged: spy.mock.calls.flat().join("\n") }; } finally { spy.mockRestore(); }
};

it("shows the steps, the model, its tokens and the chat, but no text and nobody's profile", async () => {
  const { server, user, id } = await traced("something soothing for my unwell grandmother, call 9876543210", KEY);
  const sent = server.all();
  for (const part of ["genie-message", "twiggy-genie", "view_cart", '"ls_model_name"', '"input_tokens":1', '"answered_by":"mock"', `"thread_id":"${id}"`]) expect(sent).toContain(part);
  for (const secret of ["soothing", "grandmother", "khichdi", "9876543210", "[PHONE", "peanut", user.userId, "test-key"]) expect(sent).not.toContain(secret);
});
it("adds the text only when asked to, and always masked", async () => {
  const { server } = await traced("something soothing for my unwell grandmother, call 9876543210", { ...KEY, LANGSMITH_TEXT: "on" });
  expect(server.all()).toContain("grandmother, call [PHONE_1]");
  expect(server.all()).toContain("khichdi");
  expect(server.all()).not.toContain("9876543210");
});
it("shows a failed model by its status, and the next one that helped", async () => {
  const { value } = await quietly(() => traced("something soothing for my grandmother", KEY, [scripted([apiError(429)], "first").provider, scripted(["Try khichdi."], "second").provider]));
  expect(value.server.all()).toContain("failed with status 429");
  expect(value.server.all()).toContain('"ls_provider":"second"');
});
it("sends nothing during the reply, and does nothing at all without a key", async () => {
  const server = langsmith();
  const trace = startTrace("x", KEY, server.send)!;
  trace.tool({ name: "view_cart", ok: true, ms: 1 });
  trace.end();
  expect(server.got).toHaveLength(0);
  expect(startTrace("x", {})).toBeNull();
  expect(startTrace("x", { ...KEY, LANGSMITH_TRACING: "false" })).toBeNull();
});
it.each([[429, "a used-up allowance"], [500, "an outage"]])("leaves LangSmith alone for a while after status %i, %s, and the reply is not affected", async (status) => {
  const { value, logged } = await quietly(() => traced("one masala dosa", KEY, [], langsmith(status)));
  expect(value.events.some((e) => e.type === "preview")).toBe(true);
  expect(startTrace("x", KEY)).toBeNull();
  expect(logged).toContain(`"source":"langsmith","status":${status}`);
  expect(logged).not.toContain("test-key");
});
it("survives LangSmith being unreachable", async () => {
  const { value } = await quietly(async () => {
    const trace = startTrace("x", KEY, (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch)!;
    trace.end();
    await trace.send();
    return startTrace("x", KEY);
  });
  expect(value).toBeNull();
});
