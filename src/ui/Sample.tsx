"use client";

import { useEffect, useRef } from "react";
import { Avatar } from "./icons";

const TALK = [
  ["user", "Kuch spicy under 300, no peanuts"], ["assistant", "Mysore Masala Dosa, ₹272, in 18 minutes. Shall I place it?"],
  ["user", "Make it two"], ["assistant", "2 × Mysore Masala Dosa for ₹544. Shall I place it?"], ["user", "Haan, kar do"],
] as const;

/** The example chat on the welcome page plays once, message by message. Without scripts, or with less motion, it is simply there. */
export function Sample() {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const box = list.current;
    if (!box || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let undo: (() => void) | undefined;
    let gone = false;
    // globals.css shows everything after 3 seconds by itself, should this never load.
    import("gsap").then(({ gsap }) => {
      if (gone) return;
      const scene = gsap.context(() => {
        const show = gsap.timeline({ defaults: { ease: "back.out(1.6)", duration: 0.4 } });
        gsap.set("li", { animation: "none", opacity: 0 });
        for (const li of gsap.utils.toArray<HTMLElement>("li")) {
          const theirs = li.classList.contains("assistant");
          show.fromTo(li, { opacity: 0, y: 14, scale: 0.92, transformOrigin: theirs ? "0% 0%" : "100% 0%" }, { opacity: 1, y: 0, scale: 1 }, theirs ? "+=0.25" : "+=0.55");
          if (!theirs) continue;
          show.fromTo(li.querySelector(".typing"), { opacity: 1 }, { opacity: 0, duration: 0.15, ease: "none" }, "+=0.55")
            .fromTo(li.querySelector("p span"), { opacity: 0 }, { opacity: 1, duration: 0.25, ease: "none" }, "<");
        }
      }, box);
      undo = () => scene.revert();
    }, () => {});
    return () => { gone = true; undo?.(); };
  }, []);

  return (
    <div className="phone">
      <div className="bar"><Avatar /><div className="who"><b>Genie</b><span>online</span></div></div>
      <ul className="sample" ref={list}>
        {TALK.map(([who, text]) => (
          <li key={text} className={`turn ${who}`}><p className="bubble"><span>{text}</span>{who === "assistant" && <i className="typing" aria-hidden><i /><i /><i /></i>}</p></li>
        ))}
      </ul>
    </div>
  );
}
