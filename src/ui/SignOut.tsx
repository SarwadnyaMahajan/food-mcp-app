"use client";

import { api } from "./api";

export const SignOut = () => (
  <button className="btn link" onClick={() => api("/api/auth/sign-out", "POST", {}).finally(() => window.location.assign("/"))}>Sign out</button>
);
