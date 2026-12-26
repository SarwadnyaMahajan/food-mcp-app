import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { DomainError } from "@/core/errors";
import { careDeskOpen } from "@/core/support";

/**
 * Who may open the care desk. Email addresses are not proof of who somebody is, so the operator sets a long secret instead.
 * The browser gets a signed cookie, never the secret, and a new secret ends every old sign-in.
 */

const COOKIE = "twiggy_desk";
const HOURS = 8;
const hash = (s: string) => createHash("sha256").update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(hash(a), hash(b));
const sign = (until: string) => createHmac("sha256", process.env.CARE_DESK_KEY!).update(`care-desk:${until}`).digest("base64url");

function assertOpen(): void {
  if (!careDeskOpen()) throw new DomainError("NOT_FOUND", "There is no care desk here.");
}

export function deskCookie(key: unknown): string {
  assertOpen();
  if (typeof key !== "string" || !same(key, process.env.CARE_DESK_KEY!)) throw new DomainError("UNAUTHORIZED", "That key is not right.");
  const until = String(Date.now() + HOURS * 3_600_000);
  return `${COOKIE}=${until}.${sign(until)}; Path=/api/desk; Max-Age=${HOURS * 3_600}; HttpOnly; SameSite=Strict${process.env.VERCEL ? "; Secure" : ""}`;
}

export function requireDesk(req: Request): void {
  assertOpen();
  const [until, signature] = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d{1,16}\\.[\\w-]+)`))?.[1]?.split(".") ?? [];
  if (!until || !signature || !same(signature, sign(until)) || Number(until) < Date.now()) throw new DomainError("UNAUTHORIZED", "Please open the desk with its key.");
}
