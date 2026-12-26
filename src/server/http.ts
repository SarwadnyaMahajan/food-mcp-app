import { randomUUID } from "node:crypto";
import { DomainError, type ErrorCode } from "@/core/errors";

const STATUS: Partial<Record<ErrorCode, number>> = {
  INVALID_INPUT: 400,
  UNSUPPORTED_CITY: 400,
  UNAUTHORIZED: 401,
  RATE_LIMITED: 429,
  NOT_FOUND: 404,
  PROFILE_MISSING: 403,
  VOICE_OFF: 503,
  FORBIDDEN: 403,
  OVERLOADED: 503,
};

const MAX_BODY_BYTES = 4_096;

/** Reads a body and stops as soon as it goes over the limit. */
export async function readBytes(req: Request, most: number): Promise<Buffer<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (req.body) {
    for await (const chunk of req.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > most) throw new DomainError("INVALID_INPUT", "The request body is too large.");
      chunks.push(chunk);
    }
  }
  return Buffer.concat(chunks);
}

export async function readJson(req: Request): Promise<unknown> {
  const body = await readBytes(req, MAX_BODY_BYTES);
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new DomainError("INVALID_INPUT", "The request body must be valid JSON.");
  }
}

export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";

/** True when the database had no free connection in time. Asking again shortly will work, so it is not a fault to report as one. */
export function isOverload(err: unknown): boolean {
  for (let e = err, i = 0; e instanceof Error && i < 4; e = e.cause, i++) {
    if (/timeout exceeded when trying to connect|too many (?:clients|connections)|remaining connection slots|max client connections/i.test(e.message)) return true;
  }
  return false;
}
export const overloaded = () => new DomainError("OVERLOADED", "Twiggy is very busy right now. Nothing was changed.", "Please try again in a few seconds.");

/** Turns expected failures into clear JSON and hides everything else behind a request id. */
export async function respond(work: () => Promise<unknown>): Promise<Response> {
  const requestId = randomUUID();
  const headers: Record<string, string> = { "x-request-id": requestId, "cache-control": "no-store" };
  try {
    return Response.json(await work(), { headers });
  } catch (caught) {
    const err = isOverload(caught) ? overloaded() : caught;
    if (err instanceof DomainError) {
      if (err.code === "UNAUTHORIZED") headers["www-authenticate"] = "Bearer";
      if (err.code === "RATE_LIMITED") headers["retry-after"] = "60";
      if (err.code === "OVERLOADED") headers["retry-after"] = "5";
      return Response.json({ error: { code: err.code, message: err.message, next_step: err.nextStep } }, { status: STATUS[err.code] ?? 409, headers });
    }
    console.error(JSON.stringify({ level: "error", requestId, message: err instanceof Error ? err.message : "unknown" }));
    return Response.json({ error: { code: "INTERNAL", message: "Something went wrong.", request_id: requestId } }, { status: 500, headers });
  }
}
