"use client";

import { useState } from "react";
import { api } from "./api";

/** Shown until the address is confirmed. Ordering works without it. */
export function ConfirmEmail({ email }: { email: string }) {
  const [note, setNote] = useState("");
  const send = () => api("/api/auth/send-verification-email", "POST", { email, callbackURL: "/profile" }).then(() => setNote("Sent. Open the link in that email. It can take a minute, so also look in your spam folder."), (err: Error) => setNote(err.message));
  return (
    <section className="form" aria-label="Confirm your email">
      <h2>Confirm your email</h2>
      <p>We use {email} only to get you back in if you forget your password.</p>
      {note ? <p className="muted" role="status">{note}</p> : <button className="btn" onClick={send}>Send me the link</button>}
    </section>
  );
}
