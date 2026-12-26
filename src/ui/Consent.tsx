"use client";

import { useState } from "react";
import { api } from "./api";

/** The last step before an assistant may act for someone. */
export function Consent({ app, host, email, query, denied }: { app: string; host: string; email: string; query: Record<string, string | undefined>; denied: string }) {
  const [mayOrder, setMayOrder] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function agree() {
    setBusy(true);
    setError("");
    try {
      window.location.assign((await api<{ to: string }>("/api/oauth/approve", "POST", { ...query, read_only: !mayOrder })).to);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="form">
      <h1>Let {app} order for you?</h1>
      <p>You are signed in as {email}. After this you return to <b>{host}</b>. Continue only if you started this yourself.</p>
      <fieldset>
        <legend>What may it do?</legend>
        <div className="chips">
          <label><input type="radio" name="scope" checked={mayOrder} onChange={() => setMayOrder(true)} /><span>Search and order</span></label>
          <label><input type="radio" name="scope" checked={!mayOrder} onChange={() => setMayOrder(false)} /><span>Only look</span></label>
        </div>
      </fieldset>
      <p className="muted">It gets the names of your saved addresses, your cart and your orders. It cannot see full addresses or phone numbers, and your diet and allergies always apply. You can end this on your profile page.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><button className="btn main" disabled={busy} onClick={agree}>Allow</button><a className="btn" href={denied}>Do not allow</a></div>
    </div>
  );
}
