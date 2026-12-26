import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "@/ui/api";

const net = vi.fn<typeof fetch>();
beforeEach(() => {
  net.mockReset();
  vi.stubGlobal("fetch", net);
});
afterEach(() => vi.unstubAllGlobals());
const dead = () => Promise.reject(new DOMException("timed out", "TimeoutError"));

it("asks again on a dead connection only where repeating does no harm", async () => {
  for (const [method, retry] of [["GET", undefined], ["PUT", true]] as const) {
    net.mockReset().mockImplementationOnce(dead).mockResolvedValueOnce(Response.json({ ok: 1 }));
    expect(await api("/x", method, undefined, { retry })).toEqual({ ok: 1 });
    expect(net).toHaveBeenCalledTimes(2);
  }
  net.mockReset().mockImplementation(dead);
  await expect(api("/x", "POST", {})).rejects.toThrow("could not reach Twiggy");
  expect(net).toHaveBeenCalledTimes(1);
});
it("never repeats a call the server has answered, even with an error", async () => {
  net.mockResolvedValue(Response.json({ error: { message: "No." } }, { status: 500 }));
  await expect(api("/x")).rejects.toThrow("No.");
  expect(net).toHaveBeenCalledTimes(1);
});
