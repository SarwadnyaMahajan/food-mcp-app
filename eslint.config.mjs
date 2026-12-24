import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".next/", "node_modules/", ".local/", "drizzle/", "next-env.d.ts"] },
  ...tseslint.configs.recommended,
  { rules: { "@typescript-eslint/no-unused-vars": ["error", { varsIgnorePattern: "^_", argsIgnorePattern: "^_" }] } },
  {
    // Every LLM call goes through src/agent/llm.ts, where messages are already masked.
    files: ["src/**/*.ts", "src/**/*.tsx"],
    ignores: ["src/agent/llm.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: ["@ai-sdk/*"], paths: [{ name: "ai", importNames: ["streamText", "generateText", "generateObject", "streamObject", "embed"] }] }] },
  },
  {
    // The domain core must not depend on any delivery layer or framework.
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: ["@/mcp/*", "@/agent/*", "@/app/*", "@/server/*", "**/mcp/*", "**/agent/*", "**/app/*", "**/server/*", "next", "next/*", "react"] },
      ],
    },
  },
);
