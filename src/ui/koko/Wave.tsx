"use client";

/* Adapted from Kokonut UI (MIT, @dorianbaffier, https://kokonutui.com), see THIRD_PARTY.md. From its AI Voice. The bars are the real microphone, and flat when we cannot read it. */
import { useEffect, useRef } from "react";

const BARS = 40, PITCH = 5, SAMPLE_MS = 70, REST = 0.08;

export function Wave({ stream }: { stream: MediaStream | null }) {
  const row = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = row.current;
    if (!box || !stream || typeof AudioContext === "undefined" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const sound = new AudioContext();
    const ear = sound.createAnalyser();
    ear.fftSize = 512;
    sound.createMediaStreamSource(stream).connect(ear);
    const heard = new Uint8Array(ear.fftSize);
    const levels: number[] = Array(BARS).fill(REST);
    const bars = [...box.children] as HTMLElement[];
    let [phase, last, loudest, frame] = [0, performance.now(), REST, 0];
    // Writes straight to the bars, so a frame never redraws the chat.
    const tick = (now: number) => {
      ear.getByteTimeDomainData(heard);
      loudest = Math.max(loudest, Math.min(1, Math.sqrt(heard.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / heard.length) * 5));
      phase += Math.min(now - last, 100) / SAMPLE_MS;
      last = now;
      while (phase >= 1) { phase -= 1; levels.shift(); levels.push(loudest); loudest = REST; }
      box.style.transform = `translateX(${(-phase * PITCH).toFixed(2)}px)`;
      bars.forEach((bar, i) => { bar.style.transform = `scaleY(${levels[i]!.toFixed(3)})`; });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); void sound.close(); };
  }, [stream]);
  return <span className="wave" aria-hidden><span ref={row}>{Array.from({ length: BARS }, (_, i) => <i key={i} />)}</span></span>;
}
