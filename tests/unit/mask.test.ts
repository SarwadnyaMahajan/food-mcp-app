import { describe, expect, it } from "vitest";
import { maskPii, restorePii, verhoeff } from "@/privacy/mask";

const mask = (s: string) => maskPii(s).text;

describe("masks personal details", () => {
  it.each([
    ["mera number 98765 43210 hai", "mera number [PHONE_1] hai"],
    ["call +91-9876543210 now", "call [PHONE_1] now"],
    ["call 09876543210", "call [PHONE_1]"],
    ["९८७६५४३२१० pe call karo", "[PHONE_1] pe call karo"],
    ["98\u200b765\u200b43210", "[PHONE_1]"],
    ["９８７６５４３２１０", "[PHONE_1]"],
    ["mail me at a.b+c@example.co.in please", "mail me at [EMAIL_1] please"],
    ["pay from ravi.k@okhdfc", "pay from [UPI_1]"],
    ["card 4111 1111 1111 1111 cvv", "card [CARD] cvv"],
    ["pan ABCDE1234F", "pan [PAN]"],
    ["deliver to 221B Baker Street", "deliver to [ADDRESS_1]"],
    ["I live in flat no. 12B, Rose Apartments, Indiranagar. Hurry", "I live in [ADDRESS_1]. Hurry"],
    ["my pincode is 560038", "my pincode is [ADDRESS_1]"],
  ])("%s", (input, expected) => expect(mask(input)).toBe(expected));

  it("masks a valid Aadhaar number", () => {
    const base = "23456789012";
    const valid = [...Array(10).keys()].map((d) => base + d).find(verhoeff)!;
    expect(mask(`aadhaar ${valid.slice(0, 4)} ${valid.slice(4, 8)} ${valid.slice(8)}`)).toBe("aadhaar [AADHAAR]");
  });
});

describe("leaves ordering text alone", () => {
  it.each([
    "something spicy under 300 in 30 minutes", "order 10 paneer biryanis for the office", "add D0001 and D2114", "track TW-23456789AB", "from Spice House 7",
    "under ₹100000", "₹9876543210", "order 2 plates street food", "2 dosa, 3 idli, 1 vada", "budget 1500 for 12 people",
  ])("%s", (s) => expect(mask(s)).toBe(s));
});

it("numbers details across a chat, reuses labels, and restores only real ones", () => {
  const m = maskPii("9876543210 or 9876543210 or 9123456789", { PHONE: 1 });
  expect(m.text).toBe("[PHONE_2] or [PHONE_2] or [PHONE_3]");
  expect(restorePii("Calling [PHONE_2], not [PHONE_1] or [CARD]", m.originals)).toBe("Calling 9876543210, not [PHONE_1] or [CARD]");
  expect(maskPii("say [PHONE_1] 9876543210").text).toBe("say (PHONE) [PHONE_1]");
});
