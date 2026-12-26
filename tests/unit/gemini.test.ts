import { afterEach, expect, it, vi } from "vitest";
import { generateText } from "ai";
import { geminiFromEnv } from "@/agent/llm";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup(keys: string[], statuses: number[]) {
  const seen: (string | null)[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    seen.push(new Headers(init.headers).get("x-goog-api-key"));
    const status = statuses.shift() ?? 200;
    return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: "ok" }] }, finishReason: "STOP" }] },
      { status, headers: { "retry-after": "10" } });
  });
  const env = Object.fromEntries(keys.map((key, i) => ["GOOGLE_GENERATIVE_AI_API_KEY" + (i ? "_" + (i + 1) : ""), key]));
  const google = geminiFromEnv(env)!;
  const ask = (model = "gemini-primary") => generateText({ model: google(model), prompt: "test", maxRetries: 0 });
  return { seen, ask };
}

it("rotates across concurrent calls and both models", async () => {
  const { seen, ask } = setup(["a", "b", "c", "d"], []);
  await Promise.all([ask(), ask(), ask(), ask(), ask()]);
  await ask("gemini-backup");
  expect(seen).toEqual(["a", "b", "c", "d", "a", "b"]);
});

it("skips blank and duplicate keys and respects Retry-After", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { seen, ask } = setup([" a ", "", "a", "b"], [429]);
  await ask();
  await ask();
  vi.setSystemTime(Date.now() + 10001);
  await ask();
  expect(seen).toEqual(["a", "b", "b", "a"]);
});

it("stops when all keys are unavailable", async () => {
  const { seen, ask } = setup(["a", "b"], [403, 429]);
  await expect(ask()).rejects.toMatchObject({ statusCode: 429 });
  await expect(ask()).rejects.toMatchObject({ statusCode: 429 });
  expect(seen).toEqual(["a", "b"]);
});
