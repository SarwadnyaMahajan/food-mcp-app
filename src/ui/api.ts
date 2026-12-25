const GIVE_UP_MS = 12_000;

/** Calls our API and turns a failure into a message a person can act on. */
export async function api<T>(url: string, method = "GET", body?: unknown, { retry = false } = {}): Promise<T> {
  // A phone that changes networks can leave a request hanging for minutes, so none may wait longer than this.
  const once = () => fetch(url, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(GIVE_UP_MS) });
  let res: Response;
  try {
    // Only calls that the server can recognise as repeats may ask for a second try.
    res = await once().catch((err) => { if (retry) return once(); throw err; });
  } catch {
    throw new Error("I could not reach Twiggy. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as { error?: { message?: string; next_step?: string }; message?: string } | null;
  if (!res.ok) throw new Error([data?.error?.message ?? data?.message ?? "Something went wrong. Please try again.", data?.error?.next_step].filter(Boolean).join(" "));
  return data as T;
}
