import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { authenticate, issueToken } from "@/core/tokens";
import type { Connection } from "@/db/client";
import { profiles, users } from "@/db/schema";

const sent: { to: string; text: string }[] = [];
vi.mock("nodemailer", () => ({ createTransport: () => ({ sendMail: async (m: { to: string; text: string }) => void sent.push(m) }) }));
let c: Connection;
beforeAll(async () => { const { connectEmbedded } = await import("@/db/client"); c = await connectEmbedded(); await c.migrate(); });
afterAll(() => { vi.unstubAllEnvs(); return c.close(); });

it("sends a link that works once, signs every device and assistant out, and tells strangers nothing", async () => {
  vi.stubEnv("SMTP_URL", "smtps://x");
  vi.stubEnv("MAIL_FROM", "genie@twiggy.test");
  const { createAuth } = await import("@/server/auth");
  const auth = createAuth(c.db);
  const post = (path: string, body: object, cookie = "") => auth.handler(new Request(`http://localhost:3000/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie }, body: JSON.stringify(body) }));
  const joined = await post("/sign-up/email", { name: "Asha", email: "asha@twiggy.test", password: "first-password" });
  const cookie = joined.headers.get("set-cookie")!.split(";")[0]!;
  await post("/sign-up/email", { name: "Guest", email: "guest-1@example.com", password: "first-password" });
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({ to: "asha@twiggy.test", text: expect.stringMatching(/verify-email\?token=/) });

  const [user] = await c.db.select({ id: users.id }).from(users).limit(1);
  await c.db.insert(profiles).values({ userId: user!.id, diet: "veg", allergens: [], city: "Pune", budget: 500, address: "x", lat: 18.5, lng: 73.8 });
  const token = await issueToken(c.db, user!.id);
  const known = await post("/request-password-reset", { email: "asha@twiggy.test" });
  const unknown = await post("/request-password-reset", { email: "nobody@twiggy.test" });
  expect([known.status, await known.text()]).toEqual([unknown.status, await unknown.text()]);
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  const link = sent[1]!.text.match(/\/reset\?token=([\w-]+)/)![1]!;
  expect((await post("/reset-password", { token: link, newPassword: "second-password" })).status).toBe(200);
  expect((await post("/reset-password", { token: link, newPassword: "third-password" })).status).toBe(400);
  expect((await post("/sign-in/email", { email: "asha@twiggy.test", password: "first-password" })).status).toBe(401);
  expect((await post("/sign-in/email", { email: "asha@twiggy.test", password: "second-password" })).status).toBe(200);
  expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
  expect(await authenticate(c.db, `Bearer ${token}`)).toBeNull();
  // Nobody can fill a stranger's inbox.
  for (let i = 0; i < 5; i++) await post("/request-password-reset", { email: "asha@twiggy.test" });
  await new Promise((r) => setTimeout(r, 50));
  expect(sent.length).toBeLessThanOrEqual(3);
});
