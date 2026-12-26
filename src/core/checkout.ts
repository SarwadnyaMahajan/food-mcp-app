/** How an order is paid and what comes off the price. Everything here is a demo: no money ever moves. */

export const PAYMENTS = ["cash", "upi_demo"] as const;
export type Payment = (typeof PAYMENTS)[number];
export const payment = (saved: string): Payment => (PAYMENTS as readonly string[]).includes(saved) ? (saved as Payment) : "cash";

type Offer = { code: string; off: number; from: number };
/** Made up for this demo, because the menu data has none. One is used only when the person asks for it, so a plain total never changes. */
export const OFFERS: readonly Offer[] = [{ code: "GENIE50", off: 50, from: 299 }, { code: "FEAST100", off: 100, from: 799 }];

export const findOffer = (code: string) => OFFERS.find((o) => o.code === code.trim().toUpperCase());
/** The dishes must still cost enough when the order is placed, not only when the offer was chosen. */
export const discountOn = (subtotal: number, code: string): number => {
  const offer = findOffer(code);
  return offer && subtotal >= offer.from ? offer.off : 0;
};
export const describeOffers = (subtotal: number) =>
  OFFERS.map((o) => ({ code: o.code, detail: `₹${o.off} off from ₹${o.from}`, usable: subtotal >= o.from }));
