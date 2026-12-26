/**
 * A connection can die without the browser noticing. Chrome tests one that has been silent for 10 seconds before using it again, and
 * needs up to 10 more to replace it. So the first try ends just after the 10 seconds, and the second leaves time for a new connection.
 */
const TRIES_MS = { only: 12_000, first: 10_500, second: 25_000 };

/** Calls our API and turns a failure into a message a person can act on. */
export async function api<T>(url: string, method = "GET", body?: unknown, { retry = method === "GET" } = {}): Promise<T> {
  const send = (ms: number) => fetch(url, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  let res: Response;
  try {
    // Reading can always be repeated. Any other call must ask for a second try, and only if repeating it does no harm.
    res = await (retry ? send(TRIES_MS.first).catch(() => send(TRIES_MS.second)) : send(TRIES_MS.only));
  } catch {
    throw new Error("I could not reach Twiggy. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as { error?: { message?: string; next_step?: string }; message?: string } | null;
  if (!res.ok) throw new Error([data?.error?.message ?? data?.message ?? "Something went wrong. Please try again.", data?.error?.next_step].filter(Boolean).join(" "));
  return data as T;
}
