"use client";

import { useEffect, useRef, useState } from "react";
import { Avatar } from "./icons";

const TALKS = [
  [["user", "Kuch spicy under 300, no peanuts"], ["assistant", "Mysore Masala Dosa, ₹272, in 18 minutes. Shall I place it?"], ["user", "Make it two"], ["assistant", "2 × Mysore Masala Dosa for ₹544. Shall I place it?"], ["user", "Haan, kar do"], ["assistant", "Done! It is on its way."]],
  [["user", "A dosa for Mom, she cannot have milk"], ["assistant", "Masala Dosa, ₹272, no dairy. Shall I place it?"], ["user", "Yes please"], ["assistant", "Done! It is on its way to Mom."]],
  [["user", "Mera usual mangwa do"], ["assistant", "Idli Sambar, ₹272, in 40 minutes. Shall I place it?"], ["user", "Haan ji"], ["assistant", "Ho gaya! Khana nikal gaya hai."]],
] as const;

/** Room the shop, the scooter and the house take on the road, in pixels. */
const [SHOP, SCOOTER, HOUSE] = [54, 60, 56];

/** The scene on the welcome page: a chat plays, and on the yes a scooter brings the food home. Then the next one. Without scripts, or with less motion, the first chat is simply there. */
export function Sample() {
  const scene = useRef<HTMLDivElement>(null);
  const film = useRef<{ paused: (stop: boolean) => unknown } | null>(null);
  const [talk, setTalk] = useState(0);
  const [stopped, setStopped] = useState(false);

  useEffect(() => {
    const box = scene.current;
    if (!box || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let undo: (() => void) | undefined;
    let gone = false;
    // globals.css shows the chat after 3 seconds by itself, should this never load.
    import("gsap").then(({ gsap }) => {
      if (gone) return;
      const all = gsap.context(() => {
        const view = box.querySelector<HTMLElement>(".screen")!;
        const lane = box.querySelector<HTMLElement>(".lane")!;
        const show = gsap.timeline({ defaults: { ease: "back.out(1.6)", duration: 0.4 }, onComplete: () => setTalk((n) => (n + 1) % TALKS.length) });
        film.current = show;
        gsap.set("li", { animation: "none", opacity: 0 });
        show.fromTo(".scooter", { x: -36, opacity: 0 }, { x: 0, opacity: 1, duration: 0.6, ease: "power2.out" }, 0);
        for (const li of gsap.utils.toArray<HTMLElement>("li")) {
          const theirs = li.classList.contains("assistant");
          show.fromTo(li, { opacity: 0, y: 14, scale: 0.92, transformOrigin: theirs ? "0% 0%" : "100% 0%" }, { opacity: 1, y: 0, scale: 1 }, theirs ? "+=0.25" : "+=0.8")
            // Older messages move up to make room, as in any chat.
            .to(".sample", { y: () => -Math.max(0, li.offsetTop + li.offsetHeight + 14 - view.clientHeight), ease: "power2.out" }, "<");
          if (!theirs) continue;
          show.fromTo(li.querySelector(".typing"), { opacity: 1 }, { opacity: 0, duration: 0.15, ease: "none" }, "+=0.55")
            .fromTo(li.querySelector("p span"), { opacity: 0 }, { opacity: 1, duration: 0.25, ease: "none" }, "<");
        }
        show.addLabel("go", "+=0.2")
          .to(".scooter", { x: () => lane.clientWidth - SHOP - SCOOTER - HOUSE, duration: 2.8, ease: "power1.inOut" }, "go")
          .to(".wheel", { rotation: 2160, transformOrigin: "50% 50%", duration: 2.8, ease: "power1.inOut" }, "go")
          .to(".rider-body", { y: -1.5, duration: 0.14, repeat: 19, yoyo: true, ease: "sine.inOut" }, "go")
          .to(".wind", { opacity: 0.7, duration: 0.3, ease: "none" }, "go+=0.4").to(".wind", { opacity: 0, duration: 0.3, ease: "none" }, "go+=2.1")
          .to(".glow", { opacity: 1, duration: 0.2, ease: "none" }, "go+=2.7")
          .fromTo(".home", { scale: 1 }, { scale: 1.12, transformOrigin: "50% 100%", duration: 0.18, repeat: 1, yoyo: true, ease: "power2.out" }, "<")
          .fromTo(".here", { opacity: 0, y: 6, scale: 0.8 }, { opacity: 1, y: 0, scale: 1 }, "<")
          .to("li, .here, .scooter, .glow", { opacity: 0, duration: 0.35, ease: "none" }, "+=1.8");
      }, box);
      undo = () => { film.current = null; all.revert(); };
    }, () => {});
    return () => { gone = true; undo?.(); };
  }, [talk]);

  return (
    <div className={`scene ${stopped ? "stopped" : ""}`} ref={scene}>
      <div className="lane" aria-hidden>
        <svg className="shop" viewBox="0 0 46 46" width="46" height="46"><path className="wall" d="M6 20h34v26H6z" /><path className="roof" d="M4 8h38l4 13a5 5 0 0 1-9.200 2 5 5 0 0 1-9.200 0 5 5 0 0 1-9.200 0 5 5 0 0 1-9.200 0A5 5 0 0 1 0 21z" /><path className="hole" d="M11 30h12v9H11zM28 30h8v16h-8z" /></svg>
        <svg className="scooter" viewBox="0 0 60 48" width={SCOOTER} height="48">
          <path className="wind" d="M0 16h7M-3 24h8M1 32h6" />
          <g className="rider-body">
            <path className="skin" d="M34 14c-4 2-6 7-6 13h9l1 8" /><path className="skin" d="m34 17 9 3" />
            <circle className="helmet" cx="35" cy="7" r="6" /><path className="visor" d="M37 6.500h4.500" />
            <path className="frame" d="M9 34c0-6 5-8 11-8h11l5 8h7l4-16h-5M46 20l5 20" />
            <rect className="box" x="4" y="8" width="20" height="17" rx="3" /><path className="mark" d="M10 20c1-4 4-6 8-8 0 5-2 8-7 8" />
          </g>
          {[15, 50].map((x) => <g key={x} className="wheel"><circle cx={x} cy="40" r="7" /><path d={`M${x - 5} 40h10M${x} 35v10`} /></g>)}
        </svg>
        <svg className="home" viewBox="0 0 48 46" width="48" height="46"><path className="wall" d="M7 20h34v26H7z" /><path className="roof" d="M24 2 48 22H0z" /><path className="hole" d="M12 27h10v9H12zM28 28h8v18h-8z" /><path className="glow" d="M12 27h10v9H12zM28 28h8v18h-8z" /></svg>
        <span className="here">Delivered</span>
      </div>
      <div className="phone">
        <div className="bar"><Avatar /><div className="who"><b>Genie</b><span>online</span></div>
          <button type="button" className="icon hold" aria-label={stopped ? "Play the example" : "Pause the example"} onClick={() => { film.current?.paused(!stopped); setStopped(!stopped); }}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="currentColor"><path d={stopped ? "M7 4.500v15l13-7.500z" : "M7 5h3.500v14H7zM13.500 5H17v14h-3.500z"} /></svg>
          </button>
        </div>
        <div className="screen">
          <ul className="sample" key={talk}>
            {TALKS[talk]!.map(([who, text]) => (
              <li key={text} className={`turn ${who}`}><p className="bubble"><span>{text}</span>{who === "assistant" && <i className="typing" aria-hidden><i /><i /><i /></i>}</p></li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
