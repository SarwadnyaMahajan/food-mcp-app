"use client";

import { encode } from "uqr";
import { rupees } from "./order";

/** Shows where a payment would happen. The code holds a plain sentence, not a payment address, so scanning it can never move money. */
export function DemoQr({ total }: { total: number }) {
  const { data, size } = encode(`Twiggy Genie demo. ${rupees(total)}. This is not a payment.`, { border: 2 });
  const path = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
  return (
    <div className="qr">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Demo QR code" shapeRendering="crispEdges"><path d={path} fill="#111b21" /></svg>
      <p className="muted">Demo only. Scanning shows a text and takes no money.</p>
    </div>
  );
}
