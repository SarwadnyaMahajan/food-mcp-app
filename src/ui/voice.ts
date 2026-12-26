"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { languageOf } from "@/agent/language";

const MOST_SECONDS = 15;
const FORMATS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

/** Records one short message and returns it as text. */
export function useMic(onText: (text: string) => void, onProblem: (message: string) => void) {
  const [state, setState] = useState<"idle" | "recording" | "reading">("idle");
  /** The live microphone, for the bars on the screen. */
  const [stream, setStream] = useState<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const dropped = useRef(false);
  const stop = useCallback(() => { if (recorder.current?.state === "recording") recorder.current.stop(); }, []);
  /** Stops without sending anything. */
  const cancel = useCallback(() => { dropped.current = true; stop(); }, [stop]);
  useEffect(() => cancel, [cancel]);

  const start = useCallback(async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return onProblem("I cannot use the microphone. Allow it in your browser, or type instead.");
    }
    const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
    const r = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 });
    const parts: Blob[] = [];
    const limit = setTimeout(() => r.state === "recording" && r.stop(), MOST_SECONDS * 1_000);
    r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = async () => {
      clearTimeout(limit);
      setStream(null);
      stream.getTracks().forEach((t) => t.stop());
      if (dropped.current) return setState("idle");
      setState("reading");
      try {
        const res = await fetch("/api/voice/listen", { method: "POST", headers: { "content-type": r.mimeType || "audio/webm" }, body: new Blob(parts) });
        const data = (await res.json()) as { text?: string; error?: { message: string; next_step?: string } };
        if (data.text) onText(data.text);
        else onProblem([data.error?.message ?? "I did not catch that.", data.error?.next_step].filter(Boolean).join(" "));
      } catch {
        onProblem("I could not send the recording. Check your connection, or type instead.");
      } finally {
        setState("idle");
      }
    };
    recorder.current = r;
    dropped.current = false;
    r.start();
    setStream(stream);
    setState("recording");
  }, [onText, onProblem]);

  return { state, stream, start, stop, cancel };
}

/** One player for the whole page. Phones only allow sound that began with a tap, so the tap on the microphone unlocks it. */
export function createSpeaker() {
  const audio = new Audio();
  let url = "";
  const quiet = () => {
    audio.pause();
    window.speechSynthesis?.cancel();
  };
  return {
    unlock() {
      audio.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
      void audio.play().catch(() => {});
    },
    quiet,
    async say(conversationId: string, text: string) {
      quiet();
      try {
        const res = await fetch("/api/voice/speak", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversation_id: conversationId }) });
        if (!res.ok) throw new Error();
        URL.revokeObjectURL(url);
        url = URL.createObjectURL(await res.blob());
        audio.src = url;
        await audio.play();
      } catch {
        // The browser's own voice is free and always there.
        const words = new SpeechSynthesisUtterance(text);
        const lang = languageOf(text) === "hi" ? "hi-IN" : "en-IN";
        const voices = window.speechSynthesis?.getVoices() ?? [];
        const voiceFor = (l: string) => voices.find((v) => v.lang.replace("_", "-") === l);
        // Many computers have no Hindi voice. An Indian English one still reads Hinglish well.
        const voice = voiceFor(lang) ?? voiceFor("en-IN");
        words.voice = voice ?? null;
        words.lang = voice?.lang ?? lang;
        window.speechSynthesis?.speak(words);
      }
    },
  };
}
export type Speaker = ReturnType<typeof createSpeaker>;
