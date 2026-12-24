import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".next/", "node_modules/", ".local/", "drizzle/", "next-env.d.ts"] },
  ...tseslint.configs.recommended,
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
