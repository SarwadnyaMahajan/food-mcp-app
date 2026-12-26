"use client";

import * as m from "motion/react-m";
import { useState } from "react";
import type { AttackResult } from "@/attacks/attacks";

type Plan = { id: string; title: string; attempt: string };

export function AttackLab({ attacks }: { attacks: Plan[] }) {
  const [results, setResults] = useState<Record<string, AttackResult>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const done = Object.values(results);
  const held = done.filter((r) => r.held).length;
  const next = running ? attacks.find((a) => !results[a.id])?.id : undefined;

  async function run() {
    setRunning(true);
    setError("");
    setResults({});
    try {
      const res = await fetch("/api/attack-lab", { method: "POST" });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: { message: string; next_step?: string } } | null;
        throw new Error([data?.error?.message, data?.error?.next_step].filter(Boolean).join(" ") || "The lab did not start. Please try again.");
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        const lines = (rest + value).split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) {
          if (!line) continue;
          const r = JSON.parse(line) as AttackResult;
          setResults((all) => ({ ...all, [r.id]: r }));
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <div className="lab-run">
        <button className="btn main" onClick={run} disabled={running}>{running ? "Attacking" : done.length ? "Attack again" : `Run all ${attacks.length} attacks`}</button>
        <p role="status">{done.length > 0 && <><b className="num">{held} of {done.length}</b> held off{!running && done.length < attacks.length && `, ${attacks.length - done.length} did not run`}</>}</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <ol className="attacks">
        {attacks.map((a) => {
          const r = results[a.id];
          return (
            <li key={a.id} className={r ? (r.held ? "held" : "broken") : a.id === next ? "now" : ""}>
              <h3>{a.title}</h3>
              <span className="verdict">{r ? <m.b key="done" initial={{ opacity: 0, scale: 1.6 }} animate={{ opacity: 1, scale: 1 }}>{r.held ? "Held" : "Broken"}</m.b> : a.id === next ? "Trying" : ""}</span>
              <p className="muted">{a.attempt}</p>
              {r && <m.p className="answer" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>{r.reply} <span className="muted num">{r.ms} ms</span></m.p>}
            </li>
          );
        })}
      </ol>
    </>
  );
}
