"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { api } from "./api";

export function ResetForm({ token }: { token: string }) {
  const [state, setState] = useState<"ask" | "busy" | "done">("ask");
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("busy");
    setError("");
    try {
      await api("/api/auth/reset-password", "POST", { token, newPassword: String(new FormData(e.currentTarget).get("password")) });
      setState("done");
    } catch (err) {
      setError((err as Error).message);
      setState("ask");
    }
  }
  if (!token) return <div className="form"><h1>This link does not work</h1><p>Open the newest link from your email, or ask for another one on the sign-in page.</p><Link className="btn main" href="/">Go to sign in</Link></div>;
  if (state === "done") return <div className="form"><h1>Your password is changed</h1><p>Every device and every connected assistant was signed out.</p><Link className="btn main" href="/">Sign in</Link></div>;
  return (
    <form className="form" onSubmit={submit}>
      <h1>Choose a new password</h1>
      <label className="field"><span>New password</span><input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /><small>At least 8 characters</small></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn main" disabled={state === "busy"}>Save password</button>
    </form>
  );
}
