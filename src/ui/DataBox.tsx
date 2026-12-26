"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "./api";

type Taste = { id: string; label: string; liking: "like" | "dislike" };

/** Saved tastes, and a person's right to take or delete their data. */
export function DataBox({ saved }: { saved: Taste[] }) {
  const [tastes, setTastes] = useState(saved);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState("");
  const run = (work: () => Promise<void>) => work().catch((err: Error) => setError(err.message));
  return (
    <section className="form" aria-label="Your data">
      <h2>What Genie remembers</h2>
      {tastes.length ? (
        <ul className="lines">
          {tastes.map((t) => (
            <li key={t.id}>
              <span>{t.liking === "like" ? "Likes" : "Dislikes"} {t.label.toLowerCase()}</span>
              <button className="btn" aria-label={`Forget ${t.label}`} onClick={() => run(async () => setTastes((await api<{ tastes: Taste[] }>("/api/tastes", "DELETE", { id: t.id })).tastes))}>Forget</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted">Nothing yet. In the chat, say &quot;remember I love paneer&quot;.</p>}
      <h2>Your data</h2>
      <p className="muted">What we save and who sees it: <Link href="/privacy">privacy policy</Link></p>
      <div className="actions">
        <a className="btn" href="/api/account" download="twiggy-genie-data.json">Download my data</a>
        {!sure && <button className="btn" onClick={() => setSure(true)}>Delete my account</button>}
      </div>
      {sure && (
        <div role="alert">
          <p>This deletes your profile, chats, orders and tokens for good.</p>
          <div className="actions">
            <button className="btn danger" onClick={() => run(async () => { await api("/api/account", "DELETE", { confirm: "delete" }); window.location.assign("/"); })}>Delete everything</button>
            <button className="btn" onClick={() => setSure(false)}>Keep my account</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
