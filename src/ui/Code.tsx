"use client";

import { useState } from "react";

/** A command or a piece of a file, with a button that copies it. */
export function Code({ children, label }: { children: string; /** The file it belongs in, or what it is. */ label?: string }) {
  const [note, setNote] = useState("Copy");
  const say = (text: string) => { setNote(text); setTimeout(() => setNote("Copy"), 2_000); };
  return (
    <div className="code">
      <div><span>{label}</span><button aria-label={`Copy ${label ?? "this"}`} onClick={() => void navigator.clipboard.writeText(children).then(() => say("Copied"), () => say("Select it and copy"))}><span aria-live="polite">{note}</span></button></div>
      <pre tabIndex={0}><code>{children}</code></pre>
    </div>
  );
}
