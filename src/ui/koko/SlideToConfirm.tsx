"use client";

/* Adapted from Kokonut UI (MIT, @dorianbaffier, https://kokonutui.com), see THIRD_PARTY.md. Ours has our colours, no reset, and sends a chat message. */
import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { animate, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import * as m from "motion/react-m";

const HEIGHT = 56, INSET = 4, THUMB = HEIGHT - INSET * 2;
/** How far the thumb must go before letting go counts, and how fast a flick must be to count from less far. */
const COMMIT_AT = 0.9, FLICK_SPEED = 900, FLICK_FROM = 0.45;
const TAP_SLOP = 4;
/** Past either end the thumb stretches a little instead of stopping dead. */
const band = (raw: number, max: number) => (raw > max ? max + 8 * (1 - Math.exp(-(raw - max) / 40)) : raw < 0 ? -8 * (1 - Math.exp(raw / 40)) : raw);

/** For the one thing that should not happen by a stray tap: placing an order. Enter on the keyboard and screen readers confirm in one go. */
export function SlideToConfirm({ label, busyLabel, onConfirm }: { label: string; busyLabel: string; onConfirm: () => void }) {
  const [phase, setPhase] = useState<"idle" | "dragging" | "sent">("idle");
  const calm = useReducedMotion();
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef({ pointer: 0, from: 0, moved: false });
  const x = useMotionValue(0);
  const width = useMotionValue(0);
  /** 0: the colour ends at the thumb. 1: it fills everything. */
  const cover = useMotionValue(0);
  const max = () => Math.max(1, width.get() - THUMB - INSET * 2);
  const clip = useTransform([x, width, cover], ([at, all, covered]: number[]) => `inset(0px ${(1 - covered!) * Math.max(0, all! - at! - INSET - THUMB / 2)}px 0px 0px round ${HEIGHT}px)`);
  const inked = useTransform(x, (at) => Math.min(1, Math.max(0, at) / 20));

  useLayoutEffect(() => {
    const box = track.current;
    if (!box) return;
    const watch = new ResizeObserver(() => width.set(box.offsetWidth));
    watch.observe(box);
    return () => watch.disconnect();
  }, [width]);

  const home = (velocity = 0) => {
    setPhase("idle");
    animate(x, 0, calm ? { duration: 0.15 } : { type: "spring", stiffness: 520, damping: 42, velocity });
  };
  function commit(velocity = 0) {
    setPhase("sent");
    animate(cover, 1, { duration: calm ? 0 : 0.3 });
    animate(x, max(), calm ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 42, velocity });
    // Long enough to see that it worked. The order itself never waits for an animation to end.
    setTimeout(onConfirm, calm ? 0 : 280);
  }

  function down(e: PointerEvent<HTMLButtonElement>) {
    if (phase !== "idle" || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    x.stop();
    drag.current = { pointer: e.clientX, from: x.get(), moved: false };
    setPhase("dragging");
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    if (phase !== "dragging") return;
    const by = e.clientX - drag.current.pointer;
    if (Math.abs(by) > TAP_SLOP) drag.current.moved = true;
    x.set(band(drag.current.from + by, max()));
  }
  function up() {
    if (phase !== "dragging") return;
    const [speed, far] = [x.getVelocity(), x.get() / max()];
    if (drag.current.moved && (far >= COMMIT_AT || (speed > FLICK_SPEED && far > FLICK_FROM))) commit(speed);
    else home(speed);
  }
  async function click(e: MouseEvent) {
    if (phase !== "idle") return;
    if (e.detail === 0) return commit();
    if (drag.current.moved || calm) return;
    // A tap shows which way to go.
    await animate(x, 28, { duration: 0.18 });
    animate(x, 0, { type: "spring", stiffness: 520, damping: 42 });
  }

  const sent = phase === "sent";
  return (
    <div className={`slide ${phase}`} ref={track}>
      <span aria-hidden>{label}</span>
      <m.span aria-hidden className="ink" style={{ clipPath: clip, opacity: inked }}>{sent ? busyLabel : label}</m.span>
      <m.button type="button" aria-label={`${label}. Press Enter to confirm.`} aria-disabled={sent} style={{ x }} onClick={click} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => phase === "dragging" && home()}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d={sent ? "m5 13 4 4L19 7" : "M5 12h14m-6-6 6 6-6 6"} /></svg>
      </m.button>
    </div>
  );
}
