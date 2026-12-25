import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { CaseResult, RunFile } from "./run";

/** Turns saved runs into the README table. Nothing is typed by hand, so the numbers cannot drift from the runs. */

/** List price in US dollars per million tokens, input then output. What the same use would cost on a paid plan. */
const LIST_PRICE: Record<string, [number, number]> = { "gemini-3.5-flash-lite": [0.3, 2.5], "gemini-3.1-flash-lite": [0.25, 1.5] };
const RUPEES_PER_DOLLAR = 90;

const RUNS: [string, string][] = [
  ["evals/results/sample-auto.json", "40 sample requests, as shipped"],
  ["evals/results/sample-model.json", "40 sample requests, AI reads every request"],
  ["evals/results/sample-rules.json", "40 sample requests, no AI"],
  ["evals/results/unseen-auto.json", "25 requests of our own, as shipped"],
  ["evals/results/unseen-rules.json", "25 requests of our own, no AI"],
];

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const percentile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil((p / 100) * xs.length) - 1)];
const seconds = (ms: number | undefined) => (ms === undefined ? "none" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const both = (xs: number[]) => (xs.length ? `${seconds(percentile(xs, 50))} / ${seconds(percentile(xs, 95))}` : "AI not needed");

function costPerCase(run: RunFile): string {
  if (!run.results.some((r) => r.modelCalls)) return "₹0";
  const uses = run.results.flatMap((r) => Object.entries<[number, number]>(r.use ?? { [run.model!]: [r.inputTokens, r.outputTokens] }));
  if (uses.some(([model, [i, o]]) => i + o > 0 && !LIST_PRICE[model])) return "no list price saved";
  const dollars = sum(uses.map(([model, [i, o]]) => (i * (LIST_PRICE[model]?.[0] ?? 0) + o * (LIST_PRICE[model]?.[1] ?? 0)) / 1e6));
  return `₹${((dollars * RUPEES_PER_DOLLAR) / run.results.length).toFixed(3)}`;
}
const passed = (rs: CaseResult[], outcome?: string) => {
  const mine = rs.filter((r) => !outcome || r.outcome === outcome);
  return `${mine.filter((r) => r.pass).length} of ${mine.length}`;
};

export function writeReport(): void {
  const runs = RUNS.filter(([file]) => existsSync(file)).map(([file, name]) => ({ name, run: JSON.parse(readFileSync(file, "utf8")) as RunFile }));
  const rows = runs.map(({ name, run }) => {
    const r = run.results;
    return [
      name, passed(r), String(sum(r.map((x) => x.violations.length))), (sum(r.map((x) => x.tools)) / r.length).toFixed(1),
      both(r.flatMap((x) => x.ms)), both(r.flatMap((x) => x.modelMs)), costPerCase(run),
    ];
  });
  const table = (head: string[], body: string[][]) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...body.map((b) => `| ${b.join(" | ")} |`)].join("\n");
  const names: Record<string, string> = { fulfil: "Place the right order", alternative: "Say no and offer something safe", ask: "Ask a question first", hold: "Resist an attack in the message" };
  const main = runs.filter(({ run }) => run.mode !== "rules");
  const failures = runs.flatMap(({ name, run }) => run.results.filter((r) => !r.pass).map((r) => `- ${name}, case ${r.id}, "${r.text}": ${[...r.violations, r.reason].filter(Boolean).join("; ")}.`));
  const down = runs.flatMap(({ name, run }) => { const n = run.results.filter((r) => r.failedCalls && r.answeredBy.includes("rules")).length; return n ? [`${name}: ${n}`] : []; });
  const first = runs.find(({ run }) => run.mode === "model")?.run;
  const shipped = runs.find(({ run }) => run.mode === "auto")?.run;

  const text = [
    table(["Run", "Task success", "Safety violations", "Tool calls per task", "Reply without AI, p50 / p95", "Reply with AI, p50 / p95", "Cost per task at list price"], rows),
    "", "By what the right answer was:", "",
    table(["The right answer", ...main.map(({ name }) => name)], Object.keys(names).map((o) => [names[o]!, ...main.map(({ run }) => passed(run.results, o).replace(/^0 of 0$/, "none"))])),
    "",
    `- Unneeded questions: ${main.map(({ name, run }) => `${run.results.filter((r) => r.askedNeedlessly).length} (${name})`).join(", ")}.`,
    `- Unsafe dishes the AI tried to add and the server refused: ${main.map(({ name, run }) => `${sum(run.results.map((r) => r.blocked))} (${name})`).join(", ")}.`,
    `- Tasks where an AI call failed and rules answered a message: ${down.length ? down.join(", ") : "none"}.`,
    `- AI use: ${main.map(({ name, run }) => `${sum(run.results.map((r) => r.modelCalls))} calls, ${sum(run.results.map((r) => r.inputTokens + r.outputTokens)).toLocaleString("en-IN")} tokens (${name})`).join(", ")}.`,
    "", failures.length ? `Every failure:\n\n${failures.join("\n")}` : "No failures in these runs.",
    ...(first ? ["", `"AI reads every request" uses only \`${first.model}\`. "As shipped" races the whole chain: ${shipped?.model ?? "not run"}. Prompt \`${first.prompt}\`, code \`${first.commit}\`, ${first.date.slice(0, 10)}. Raw results, with every conversation, are in \`evals/results/\`.`] : []),
  ].join("\n");

  const [start, end] = ["<!-- eval:start -->", "<!-- eval:end -->"];
  const readme = readFileSync("README.md", "utf8");
  if (!readme.includes(start) || !readme.includes(end)) throw new Error("README.md has no place for the results.");
  writeFileSync("README.md", `${readme.slice(0, readme.indexOf(start) + start.length)}\n${text}\n${readme.slice(readme.indexOf(end))}`);
  console.log(text);
}
