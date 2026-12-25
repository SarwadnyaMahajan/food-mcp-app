import { DomainError } from "@/core/errors";
import { MAX_MESSAGE_LENGTH } from "@/agent/chat";
import { romanise } from "@/agent/hindi";
import { readBytes, respond } from "@/server/http";
import { createSharedLimiter } from "@/server/rate-limit";
import { requireCaller } from "@/server/session";
import { listen } from "@/voice/elevenlabs";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

const DAY_MS = 86_400_000;
/** 15 seconds of browser audio is about 250 KB. */
const MAX_AUDIO_BYTES = 600_000;
const TYPES = /^audio\/(webm|ogg|mp4|mpeg|wav|x-wav)\b/;
const perMinute = createSharedLimiter("listen", 8, 60_000);
/** The free plan is shared by everyone, so one person cannot use it all. */
const perDay = createSharedLimiter("listen-user", 40, DAY_MS);
const allPerDay = createSharedLimiter("listen-total", 150, DAY_MS);

/** Turns a short recording into text. The browser then sends that text like any typed message. */
export const POST = (req: Request) =>
  respond(async () => {
    const caller = await requireCaller(req);
    const type = req.headers.get("content-type") ?? "";
    if (!TYPES.test(type)) throw new DomainError("INVALID_INPUT", "That is not a sound recording.");
    if (!(await perMinute(caller.userId))) throw new DomainError("RATE_LIMITED", "Too many recordings at once.", "Wait a minute, or type instead.");
    const audio = await readBytes(req, MAX_AUDIO_BYTES);
    if (audio.byteLength < 1_000) throw new DomainError("INVALID_INPUT", "I did not hear anything.", "Tap the microphone and speak.");
    if (!(await perDay(caller.userId)) || !(await allPerDay("all"))) throw new DomainError("VOICE_OFF", "Voice has reached its free limit for today.", "Please type instead.");
    const text = romanise(await listen(new Blob([audio], { type }))).slice(0, MAX_MESSAGE_LENGTH);
    if (!text) throw new DomainError("INVALID_INPUT", "I did not catch that.", "Please say it again, or type it.");
    return { text };
  });
