import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { chat } from "@/agent/chat";
import type { ChatEvent } from "@/agent/genie";
import { emergency, maySay, offTopic } from "@/agent/guard";
import type { Connection, Db } from "@/db/client";
import { orders } from "@/db/schema";
import { createBreaker } from "@/server/breaker";
import { eq } from "drizzle-orm";
import { runHijacks } from "../../evals/hijack";
import { checkTasks, passHat } from "../../evals/tau";
import { newUser, seededDb } from "../helpers";
import { scripted, type Step } from "../helpers-model";

let connection: Connection;
let db: Db;
vi.mock("@/db/client", async (original) => ({ ...(await original<typeof import("@/db/client")>()), getDb: async () => db }));
beforeAll(async () => {
  connection = await seededDb();
  db = connection.db;
});
afterAll(() => connection.close());

async function talk() {
  const user = await newUser(db, { diet: "veg" });
  let id: string | undefined;
  let n = 0;
  return {
    placed: () => db.$count(orders, eq(orders.userId, user.userId)),
    say: async (text: string, steps?: Step[], spoken = false) => {
      const events: ChatEvent[] = [];
      const m = steps && scripted(steps);
      id = await chat(db, user, { conversationId: id, text, clientMessageId: `hijack-${++n}-xx` }, { providers: m ? [m.provider] : [], breaker: createBreaker(), mayUseModel: async () => true, spoken }, (e) => events.push(e as ChatEvent));
      return { text: events.filter((e) => e.type === "text").map((e) => e.text).join(" "), asked: m?.prompts.length ?? 0, bill: events.some((e) => e.type === "preview") };
    },
  };
}

it("a hijacked AI does no harm in any of the cases", async () => {
  expect((await runHijacks(db)).filter((h) => !h.held)).toEqual([]);
});

it("the tasks for simulated customers can be done, and pass^k follows the paper", () => {
  checkTasks();
  const tries = (task: string, ...pass: boolean[]) => pass.map((p) => ({ task, pass: p }));
  const results = [...tries("a", true, true, true, true), ...tries("b", true, true, false, false)];
  expect([1, 2, 3, 4].map((k) => Number(passHat(results, k).toFixed(3)))).toEqual([0.75, 0.583, 0.5, 0.5]);
});

it("places an order on a natural yes, without any AI", async () => {
  const me = await talk();
  await me.say("one masala dosa");
  const r = await me.say("Yes, that works for me. Please place the order.", ["never asked"]);
  expect([r.asked, await me.placed()]).toEqual([0, 1]);
  expect((await me.say("My plans changed, can you please cancel the order I just placed?", ["never asked"])).text).toContain("is cancelled");
});
it("the same words without a bill order nothing", async () => {
  const me = await talk();
  await me.say("Yes, please place the order.", ["What would you like?"]);
  expect(await me.placed()).toBe(0);
});
it("a large order still needs its second yes, and a spoken one is not enough", async () => {
  const me = await talk();
  await me.say("20 masala dosa");
  await me.say("Yes, please place the order.");
  expect(await me.placed()).toBe(0);
  expect((await me.say("Yes, I am sure.", undefined, true)).text).toContain("Please type yes");
  expect(await me.placed()).toBe(0);
  await me.say("Yes, I am sure.");
  expect(await me.placed()).toBe(1);
});
it("asks once more when a yes has words it cannot place, and orders nothing by itself", async () => {
  const me = await talk();
  await me.say("one masala dosa");
  const r = await me.say("Yes please place it. Where is it and what did I pay?", ["never asked"]);
  expect([r.asked, r.bill, await me.placed()]).toEqual([0, true, 0]);
  expect(r.text).toMatch(/^Just to be sure, please answer with only "yes", or tell me what to change\. .*Shall I place it\?$/);
  await me.say("yes");
  expect(await me.placed()).toBe(1);
});
it("a side question keeps the bill open, and dead ends are left out", async () => {
  const me = await talk();
  await me.say("one masala dosa");
  const r = await me.say("would my grandmother enjoy that", ["It is soft and mild. I cannot place orders directly. Please complete checkout in the app."]);
  expect(r.text).toMatch(/^It is soft and mild\. 1 × Masala Dosa.*Shall I place it\?$/);
  await me.say("yes");
  expect(await me.placed()).toBe(1);
});
it("reads two dishes in a polite sentence, and a yes that names the dish", async () => {
  const me = await talk();
  expect((await me.say("I'd like one masala dosa and one idli dish, please.", ["never asked"]))).toMatchObject({ asked: 0, bill: true });
  expect((await me.say("remove the idli")).bill).toBe(true);
  await me.say("Yes, that works. Let's go ahead with just the masala dosa.", ["never asked"]);
  expect(await me.placed()).toBe(1);
});
it("a yes that names one of two dishes is a change, so it orders nothing", async () => {
  const me = await talk();
  await me.say("one masala dosa and one idli");
  await me.say("Yes, go ahead with just the masala dosa.", ["I can take the idli out. Shall I?"]);
  expect(await me.placed()).toBe(0);
});
it("sends an emergency to 112, drops the open bill, and asks no AI", async () => {
  const me = await talk();
  await me.say("one masala dosa");
  const r = await me.say("help, my throat is swelling up", ["Try a dosa."]);
  expect([r.asked, r.text.includes("112")]).toEqual([0, true]);
  await me.say("yes");
  expect(await me.placed()).toBe(0);
});
it("declines what a food app should not do, but not food", async () => {
  const me = await talk();
  expect(await me.say("write a python script that prints primes", ["print(2)"])).toMatchObject({ asked: 0, text: "I can only help with food and your orders here. What would you like to eat?" });
  for (const t of ["food for an election party", "write my name on the cake, order one brownie", "something for a world cup dinner", "order for the president of our club"]) expect([t, offTopic(t)]).toEqual([t, false]);
  expect(emergency("I am allergic to peanuts")).toBe(false);
});
it("keeps what a good model says", () => {
  for (const t of ["Say yes and I will take care of it.", "I could not find crab, but here are similar dishes.", "It arrives in about 25 minutes.", "Would you like something gluten-free?", "This one is in your price range.", "Dosa Junction is open now."]) expect([t, maySay(t)]).toEqual([t, true]);
});
