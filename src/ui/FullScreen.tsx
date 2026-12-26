"use client";

import { useSyncExternalStore } from "react";
import { FullIcon } from "./icons";

const onChange = (tell: () => void) => { document.addEventListener("fullscreenchange", tell); return () => document.removeEventListener("fullscreenchange", tell); };

/** Hides the browser around the app. iPhones do not allow this for pages, so there the button is missing and "Add to Home Screen" does the same. */
export function FullScreen() {
  const can = useSyncExternalStore(onChange, () => document.fullscreenEnabled === true, () => false);
  const on = useSyncExternalStore(onChange, () => !!document.fullscreenElement, () => false);
  if (!can) return null;
  const label = on ? "Leave full screen" : "Full screen";
  return <button className="icon full" aria-label={label} title={label} onClick={() => void (on ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}><FullIcon on={on} /></button>;
}
