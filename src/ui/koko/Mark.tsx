/* Adapted from Kokonut UI (MIT, @dorianbaffier, https://kokonutui.com), see THIRD_PARTY.md. From its Marker Text, as plain SVG and CSS, so the front page needs no script for it. */
import type { ReactNode } from "react";

const INK = { highlight: "M3 24C24 18 40 26 62 20S90 23 97 18", underline: "M2 36C22 33 40 38 60 35S88 33 98 36" };

/** A few words marked by hand. Keep them short: they do not wrap. */
export const Mark = ({ children, type = "highlight" }: { children: ReactNode; type?: keyof typeof INK }) => (
  <span className={`marked ${type}`}><svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden><path d={INK[type]} pathLength={1} /></svg>{children}</span>
);
