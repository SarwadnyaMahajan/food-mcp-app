"use client";

import { useRef } from "react";

/** A short film about Genie, made with the code in `video/`. Nothing is downloaded until someone opens it. */
export function Film() {
  const box = useRef<HTMLDialogElement>(null);
  const film = useRef<HTMLVideoElement>(null);
  return (
    <>
      <button type="button" className="btn film-open" onClick={() => { box.current?.showModal(); void film.current?.play().catch(() => {}); }}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="currentColor"><path d="M7 4.5v15l13-7.5z" /></svg>Watch the short film
      </button>
      <dialog ref={box} className="film" aria-label="A short film about Genie" onClose={() => film.current?.pause()} onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
        <video ref={film} src="/film.mp4" preload="none" controls playsInline muted />
        <button type="button" className="btn" onClick={() => box.current?.close()}>Close</button>
      </dialog>
    </>
  );
}
