import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { atChosenAddress } from "@/core/addresses";
import type { City } from "@/core/constants";
import { DomainError } from "@/core/errors";
import type { Caller } from "@/core/tokens";
import { getDb } from "@/db/client";
import { conversations, profiles } from "@/db/schema";
import { getAuth } from "./auth";
import { createRateLimiter } from "./rate-limit";

/** Browsers send Origin on every POST. A different site's origin means a forged request. */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) {
    throw new DomainError("UNAUTHORIZED", "This request did not come from our site.");
  }
}

/** A wide limit on everything one person asks for. Counted per server, so it costs no Redis call. Costly routes have stricter ones. */
const allowPerson = createRateLimiter(300, 60_000);

export async function requireSession(req: Request) {
  if (req.method !== "GET") assertSameOrigin(req);
  const found = await (await getAuth()).api.getSession({ headers: req.headers });
  if (!found) throw new DomainError("UNAUTHORIZED", "Please sign in.");
  if (!allowPerson(found.user.id)) throw new DomainError("RATE_LIMITED", "Too many requests.", "Wait a minute and try again.");
  return found;
}

export const requireUser = async (req: Request): Promise<{ id: string; name: string; email: string }> => (await requireSession(req)).user;

/** "Chrome on Windows". Only for people to recognise a device, never to decide anything. */
export function deviceName(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const browser = [["Edg", "Edge"], ["OPR", "Opera"], ["SamsungBrowser", "Samsung Internet"], ["Firefox", "Firefox"], ["FxiOS", "Firefox"], ["CriOS", "Chrome"], ["Chrome", "Chrome"], ["Safari", "Safari"]].find(([k]) => ua.includes(k!))?.[1];
  const system = [["iPhone", "iPhone"], ["iPad", "iPad"], ["Android", "Android"], ["Windows", "Windows"], ["Mac OS X", "Mac"], ["CrOS", "Chromebook"], ["Linux", "Linux"]].find(([k]) => ua.includes(k!))?.[1];
  return browser && system ? `${browser} on ${system}` : (browser ?? system ?? "Unknown device");
}

export async function loadProfile(userId: string) {
  const [row] = await (await getDb()).select().from(profiles).where(eq(profiles.userId, userId));
  return row;
}

/** The same person acting in one of their chats, which decides whose cart is used. Refuses a chat that is not theirs. */
export async function inChat(caller: Caller, id: unknown): Promise<Caller> {
  const chat = z.uuid().safeParse(id);
  const found = chat.success && (await (await getDb()).$count(conversations, and(eq(conversations.id, chat.data), eq(conversations.userId, caller.userId))));
  if (!chat.success || !found) throw new DomainError("NOT_FOUND", "That chat does not exist.", "Refresh the page and try again.");
  return atChosenAddress(await getDb(), { ...caller, chatId: chat.data });
}

/** The signed-in user, in the same shape the MCP server uses. */
export async function requireCaller(req: Request): Promise<Caller> {
  const user = await requireUser(req);
  const p = await loadProfile(user.id);
  if (!p) throw new DomainError("PROFILE_MISSING", "Please finish your profile first.");
  return { userId: user.id, profile: { diet: p.diet, allergens: p.allergens, city: p.city as City, budget: p.budget, lat: p.lat, lng: p.lng } };
}
