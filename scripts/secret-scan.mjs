// Looks for real-looking keys in every commit. Needs no extra package. Prints where, never the key itself.
import { execFileSync } from "node:child_process";

const KEYS = {
  "Google key": /AIza[0-9A-Za-z_-]{35}/, "Groq key": /gsk_[0-9A-Za-z]{40,}/, "OpenRouter key": /sk-or-v1-[0-9a-f]{40,}/, "ElevenLabs key": /\bsk_[0-9a-f]{40,}/,
  "GitHub token": /\bgh[pousr]_[0-9A-Za-z]{36,}/, "Private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/, "Twiggy token": /\btwg_[A-Za-z0-9_-]{43}\b/,
  "Database password": /postgres(?:ql)?:\/\/[^\s:"'`$<>]+:[^\s@"'`$<>]{8,}@(?!localhost|127\.0\.0\.1)/, "Filled-in setting": /^\+?(?:[A-Z_]*(?:API_KEY|TOKEN|SECRET))=["']?[A-Za-z0-9_-]{16,}/,
};
const log = execFileSync("git", ["log", "--all", "-p", "--format=commit %h", "--no-color"], { maxBuffer: 1e9 }).toString();
let commit = "", file = "", found = 0, lines = 0;
for (const line of log.split("\n")) {
  if (line.startsWith("commit ")) commit = line.slice(7);
  else if (line.startsWith("+++ ")) file = line.slice(6);
  else if (line.startsWith("+")) {
    lines++;
    for (const [name, pattern] of Object.entries(KEYS)) if (pattern.test(line)) { found++; console.log(`${name} in ${file}, commit ${commit}`); }
  }
}
console.log(`${lines} added lines checked, ${found} possible secrets`);
process.exit(found || !lines ? 1 : 0);
