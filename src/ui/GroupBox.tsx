"use client";

import { useState } from "react";
import { api } from "./api";

export type Group = { code: string; added: { by: string; dish_id: string; quantity: number }[] };

/** The host's side of a group order, inside the cart panel. */
export function GroupBox({ chat, group, names, onChange }: { chat: string | null; group: Group | null; names: Map<string, string>; onChange: (g: Group | null) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote("");
    try { await work(); } catch (err) { setNote((err as Error).message); }
    setBusy(false);
  };
  if (!group) {
    return (
      <section>
        <button className="btn" disabled={busy || !chat} onClick={() => run(async () => onChange(await api<Group>("/api/group", "POST", { chat })))}>Order with friends</button>
        <p className="muted" role="status">{note || (chat ? "" : "Pick a dish first. ") + "Friends add dishes to your cart with a link. Only you can place the order."}</p>
      </section>
    );
  }
  const link = `${window.location.origin}/group/${group.code}`;
  return (
    <section>
      <h3>Group order</h3>
      <code className="token">{link}</code>
      <div className="actions">
        <button className="btn main" onClick={() => run(async () => { await navigator.clipboard.writeText(link); setNote("Link copied."); })}>Copy link</button>
        <button className="btn" disabled={busy} onClick={() => run(async () => { await api("/api/group", "DELETE", { chat }); onChange(null); })}>End it</button>
      </div>
      {group.added.length > 0 && <ul className="added">{group.added.map((a, i) => <li key={i}><b>{a.by}</b> added {a.quantity} × {names.get(a.dish_id) ?? "a dish you removed"}</li>)}</ul>}
      <p className="muted" role="status">{note || "Anyone with this link can add dishes. It stops when you order, or after 3 hours."}</p>
    </section>
  );
}
