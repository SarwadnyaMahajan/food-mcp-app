"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api";

const DEMO_PROFILE = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500, address: "MG Road" };

/** `next` is always a path our own page built, never one from the address bar. */
export function AuthForm({ next = "/" }: { next?: string }) {
  const [creating, setCreating] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), 5_000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [busy]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      await api(creating ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email", "POST", { email: form.email, password: form.password, ...(creating && { name: form.name }) });
      window.location.assign(next);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  /** A real account with a random password, so visitors never share a cart. */
  async function tryDemo() {
    setBusy(true);
    setError("");
    try {
      // A new address each time, so a second try works even if only the first reply was lost. Unused guests are cleaned up.
      const join = () => api("/api/auth/sign-up/email", "POST", { name: "Guest", email: `guest-${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() });
      await join().catch(join);
      // Saving the same profile twice changes nothing.
      await api("/api/profile", "PUT", DEMO_PROFILE, { retry: true });
      window.location.assign(next);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <h2>{creating ? "Create your account" : "Sign in"}</h2>
      {creating && (
        <label className="field"><span>Name</span><input name="name" autoComplete="name" required maxLength={60} /></label>
      )}
      <label className="field"><span>Email</span><input name="email" type="email" autoComplete="email" required maxLength={200} /></label>
      <label className="field">
        <span>Password</span>
        <input name="password" type="password" autoComplete={creating ? "new-password" : "current-password"} required minLength={8} maxLength={128} />
        {creating && <small>At least 8 characters</small>}
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      {slow && <p className="muted" role="status">Your connection is slow. Still trying.</p>}
      <button className="btn main" disabled={busy}>{creating ? "Create account" : "Sign in"}</button>
      <div className="or">
        <button type="button" className="btn" disabled={busy} onClick={tryDemo}>Try it without an account</button>
        <small className="muted">You get a guest profile: vegetarian, no peanuts, in Bengaluru. You can change it.</small>
      </div>
      <button type="button" className="btn link" onClick={() => { setCreating(!creating); setError(""); }}>
        {creating ? "I already have an account" : "I need an account"}
      </button>
    </form>
  );
}
