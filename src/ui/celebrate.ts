import { gsap } from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";

gsap.registerPlugin(DrawSVGPlugin);

const BITS = 22;
const COLOURS = ["#f0a90b", "#00a884", "#c1291a", "#f5bd3d"];

/** An order was placed: a tick draws itself on the corner of the message and confetti falls. Only decoration, so it blocks no tap and removes itself. */
export function celebrate(over: Element | null | undefined): void {
  if (!over || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = over.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.className = "party";
  layer.setAttribute("aria-hidden", "true");
  layer.style.left = `${Math.min(box.right + 12, innerWidth - 32)}px`;
  layer.style.top = `${box.top - 6}px`;
  layer.innerHTML = '<svg viewBox="0 0 64 64" width="56" height="56"><circle cx="32" cy="32" r="28"/><path d="m20 33 8 8 16-18"/></svg>';
  for (let i = 0; i < BITS; i++) {
    const bit = document.createElement("i");
    bit.style.background = COLOURS[i % COLOURS.length]!;
    if (i % 3 === 0) bit.style.borderRadius = "50% 0"; // a leaf, like Genie's picture
    layer.append(bit);
  }
  document.body.append(layer);

  const bits = layer.querySelectorAll("i");
  const badge = layer.querySelector("svg");
  const tick = layer.querySelector("path");
  const far = () => gsap.utils.random(70, 170);
  gsap.timeline({ onComplete: () => layer.remove() })
    .from(badge, { scale: 0.4, duration: 0.35, ease: "back.out(2.4)" }, 0)
    .from(tick, { drawSVG: 0, duration: 0.35, ease: "power2.out" }, 0.15)
    .fromTo(bits, { x: 0, y: 0, scale: 0 }, { x: (i) => Math.cos((i / BITS) * Math.PI * 2) * far(), y: (i) => Math.sin((i / BITS) * Math.PI * 2) * far() * 0.7 - 40, scale: 1, rotation: "random(-240, 240)", duration: 0.55, ease: "power3.out" }, 0.2)
    .to(bits, { y: "+=150", rotation: "+=180", opacity: 0, duration: 0.8, ease: "power1.in", stagger: { each: 0.008, from: "random" } }, 0.65)
    .to(badge, { scale: 0.8, opacity: 0, duration: 0.3 }, 1.05);
}
