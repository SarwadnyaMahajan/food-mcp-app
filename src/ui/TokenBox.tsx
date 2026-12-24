"use client";

import { useState } from "react";
import { api } from "./api";

export function TokenBox({ endpoint }: { endpoint: string }) {
  const [token, setToken] = useState("");
  const [note, setNote] = useState("");

  const run = async (work: () => Promise<void>) => {
    try { await work(); } catch (err) { setNote((err as Error).message); }
  };

  return (
    <section className="form">
      <h2>Order from Claude or Cursor</h2>
      <p>Connect your assistant to <b>{endpoint}</b> with a personal token. It gets the same cart and the same safety rules.</p>
      {token && <code className="token">{token}</code>}
      <p className="muted" role="status">{note || "A token lasts 7 days. Making a new one turns off the old one."}</p>
      <div className="actions">
        <button className="btn" onClick={() => run(async () => { setToken((await api<{ token: string }>("/api/profile/token", "POST", {})).token); setNote("Copy it now. We will not show it again."); })}>Create a token</button>
        <button className="btn" onClick={() => run(async () => { await api("/api/profile/token", "DELETE"); setToken(""); setNote("All your tokens are turned off."); })}>Turn off tokens</button>
      </div>
    </section>
  );
}
