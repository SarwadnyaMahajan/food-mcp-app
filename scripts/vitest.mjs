// On Windows, a folder opened as "d:\" instead of "D:\" makes Vitest load itself twice and fail.
// Switching to the real path first avoids that. It changes nothing on other systems.
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = realpathSync.native(process.cwd()).replace(/^[a-z]:/, (d) => d.toUpperCase());
process.chdir(root);
process.argv[1] = resolve(root, "node_modules/vitest/vitest.mjs");
await import(pathToFileURL(process.argv[1]).href);
