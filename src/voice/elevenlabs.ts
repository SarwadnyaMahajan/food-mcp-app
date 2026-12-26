import { inWords } from "@/agent/hinglish";
import type { Lang } from "@/agent/language";
import { DomainError } from "@/core/errors";
import { createSharedBreaker } from "@/server/shared-breaker";
import { isOff } from "@/server/switches";

/** The only file that talks to ElevenLabs. Audio is passed on and never stored by us. */

const API = "https://api.elevenlabs.io/v1";
const VOICE = "EXAVITQu4vr4xnSDxMaL"; // Sarah, a ready-made voice the free plan may use
const LONGEST_SPOKEN = 280;

const breaker = createSharedBreaker();
/** For tests. */
export const forgetVoiceTrouble = () => ["voice/speech-to-text", "voice/text-to-speech"].forEach(breaker.success);
const voiceOff = () => new DomainError("VOICE_OFF", "Voice is not available right now.", "Please type instead.");

export const voiceReady = () => !!process.env.ELEVENLABS_API_KEY;

async function ask(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const key = process.env.ELEVENLABS_API_KEY;
  const service = `voice${path.split("/", 2).join("/")}`;
  await breaker.sync([service]);
  if (!key || (await isOff("voice")) || !breaker.allows(service)) throw voiceOff();
  let res: Response | null = null;
  // A dropped connection or a server fault gets one more try. A refusal, such as "out of credits", does not.
  for (let attempt = 0; attempt < 2 && (!res || res.status >= 500); attempt++) {
    try {
      res = await fetch(`${API}${path}`, { ...init, headers: { ...init.headers, "xi-api-key": key }, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      res = null;
    }
  }
  if (res?.ok) {
    breaker.success(service);
    return res;
  }
  // A recording it cannot read is one person's problem. Anything else is the service's.
  if (res?.status !== 400 && res?.status !== 422) breaker.failure(service, { statusCode: res?.status, responseHeaders: Object.fromEntries(res?.headers ?? []) });
  // The body can repeat what was said, so only the status is logged.
  console.error(JSON.stringify({ level: "warn", source: "voice", path: path.split("/")[1], status: res?.status ?? "no answer" }));
  throw voiceOff();
}

/** Told that the speech is Hindi mixed with English, because automatic detection took some Hinglish for other languages. */
export async function listen(audio: Blob): Promise<string> {
  const form = new FormData();
  form.set("file", audio, "speech");
  form.set("model_id", "scribe_v3");
  form.set("language_code", "hi");
  form.set("secondary_language_codes", "en");
  form.set("tag_audio_events", "false");
  const data = (await (await ask("/speech-to-text", { method: "POST", body: form }, 7_000)).json()) as { text?: string };
  return (data.text ?? "").trim();
}

/**
 * Makes a reply pleasant to hear: no symbols or order ids, and not too long.
 * In Hindi, every number is spelled out: tested on 8 prices, the voice said digits so that none was understood, and all 8 as words.
 */
export function speakable(text: string, lang: Lang = "en"): string {
  const clean = text
    .replace(/\[(?:PHONE|EMAIL|UPI|ADDRESS)_\d+\]/g, "your details")
    .replace(/ ?Order [A-Za-z0-9_-]{8,}, ?/g, " ")
    .replace(/₹\s?(\d[\d,]*\d|\d)/g, (_, n: string) => `${n.replaceAll(",", "")} ${lang === "hi" ? "rupaye" : "rupees"}`)
    .replace(/(\d+) × /g, "$1 ")
    .replace(/\d+(?!\.\d)(?<!\d\.\d*)/g, (n) => (lang === "hi" && n.length < 8 ? inWords(Number(n)) : n))
    .replace(/\s+/g, " ").trim();
  if (clean.length <= LONGEST_SPOKEN) return clean;
  // The question at the end matters most, so it is always kept.
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const last = sentences.at(-1)!.slice(0, LONGEST_SPOKEN);
  let start = "";
  for (const s of sentences.slice(0, -1)) {
    if (start.length + s.length + last.length + 2 > LONGEST_SPOKEN) break;
    start += `${s} `;
  }
  return start + last;
}

export async function speak(text: string, lang: Lang = "en"): Promise<ReadableStream<Uint8Array>> {
  const res = await ask(`/text-to-speech/${VOICE}/stream?output_format=mp3_22050_32`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, model_id: "eleven_flash_v2_5", language_code: lang }),
  }, 8_000);
  return res.body!;
}
