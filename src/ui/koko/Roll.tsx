"use client";

/* Adapted from Kokonut UI (MIT, @dorianbaffier, https://kokonutui.com), see THIRD_PARTY.md. From its cart button and order status card. */
import { AnimatePresence, usePresenceData } from "motion/react";
import * as m from "motion/react-m";
import { useState, type ReactNode, type Ref } from "react";

const Face = ({ children, ref }: { children: ReactNode; ref?: Ref<HTMLSpanElement> }) => {
  const up = (usePresenceData() as number | undefined) ?? 1;
  return <m.span ref={ref} initial={{ y: `${up * 70}%`, opacity: 0 }} animate={{ y: "0%", opacity: 1 }} exit={{ y: `${up * -70}%`, opacity: 0 }}>{children}</m.span>;
};

/** The old value rolls out while the new one rolls in. A larger number comes from below, a smaller one from above. */
export function Roll({ value, children }: { value: string | number; children?: ReactNode }) {
  const [seen, setSeen] = useState({ value, up: 1 });
  if (seen.value !== value) setSeen({ value, up: typeof value === "number" && typeof seen.value === "number" && value < seen.value ? -1 : 1 });
  return <span className="roll"><AnimatePresence initial={false} mode="popLayout" custom={seen.up}><Face key={value}>{children ?? value}</Face></AnimatePresence></span>;
}
