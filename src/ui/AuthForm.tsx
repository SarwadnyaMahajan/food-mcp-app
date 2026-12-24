"use client";

import { useState, type FormEvent } from "react";
import { api } from "./api";

export function AuthForm() {
  const [creating, setCreating] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      await api(creating ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email", "POST", { email: form.email, password: form.password, ...(creating && { name: form.name }) });
      window.location.assign("/");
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
      <button className="btn main" disabled={busy}>{creating ? "Create account" : "Sign in"}</button>
      <button type="button" className="btn link" onClick={() => { setCreating(!creating); setError(""); }}>
        {creating ? "I already have an account" : "I need an account"}
      </button>
    </form>
  );
}
