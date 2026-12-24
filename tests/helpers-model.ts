import { APICallError } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import type { Provider } from "@/agent/llm";

/** Each step of a scripted model is text, a tool call, or an error. */
export type Step = string | { tool: string; input: object } | Error;

export function scripted(steps: Step[], name = "mock") {
  const prompts: unknown[] = [];
  let i = 0;
  const model = new MockLanguageModelV4({
    doStream: async (options) => {
      prompts.push(options);
      const step = steps[Math.min(i++, steps.length - 1)]!;
      if (step instanceof Error) throw step;
      const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
      const body = typeof step === "string"
        ? [{ type: "text-start" as const, id: "t" }, { type: "text-delta" as const, id: "t", delta: step }, { type: "text-end" as const, id: "t" }]
        : [{ type: "tool-call" as const, toolCallId: `c${i}`, toolName: step.tool, input: JSON.stringify(step.input) }];
      return { stream: simulateReadableStream({ chunks: [{ type: "stream-start" as const, warnings: [] }, ...body, { type: "finish" as const, finishReason: { unified: typeof step === "string" ? ("stop" as const) : ("tool-calls" as const), raw: undefined }, usage }] }) };
    },
  });
  return { provider: { name, model } satisfies Provider, prompts };
}

/** Accepts the request and then never answers, as an overloaded provider does. */
export const silent = (name = "silent"): Provider => ({
  name,
  model: new MockLanguageModelV4({
    doStream: ({ abortSignal }) => new Promise((_, reject) => abortSignal?.addEventListener("abort", () => reject(abortSignal.reason as Error))),
  }),
});

export const apiError = (statusCode: number) => new APICallError({ message: "nope", url: "http://x", requestBodyValues: {}, statusCode, isRetryable: false });
