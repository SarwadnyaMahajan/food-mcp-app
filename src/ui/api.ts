/** Calls our API and turns a failure into a message a person can act on. */
export async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error("You seem to be offline. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as { error?: { message?: string; next_step?: string }; message?: string } | null;
  if (!res.ok) throw new Error([data?.error?.message ?? data?.message ?? "Something went wrong. Please try again.", data?.error?.next_step].filter(Boolean).join(" "));
  return data as T;
}
