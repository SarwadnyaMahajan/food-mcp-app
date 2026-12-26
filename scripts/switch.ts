import { redis } from "@/server/redis";
import { SWITCHES, switchKey, type Switch } from "@/server/switches";

/** Usage: npm run switch                    shows all switches
 *         npm run switch -- ai off          turns AI, voice or orders off on every server within 15 seconds
 *         npm run switch -- ai on */
const PATIENT_MS = 8_000;
const [name, state] = process.argv.slice(2);
if (name && (!SWITCHES.includes(name as Switch) || !["on", "off"].includes(state ?? ""))) {
  console.error(`Use: npm run switch -- <${SWITCHES.join("|")}> <on|off>`);
  process.exit(1);
}
if (name) await redis([state === "off" ? ["SET", switchKey(name as Switch), "1"] : ["DEL", switchKey(name as Switch)]], PATIENT_MS);
const now = (await redis([["MGET", ...SWITCHES.map(switchKey)]], PATIENT_MS))?.[0] as (string | null)[] | undefined;
if (!now) {
  console.error("Redis did not answer. Set TWIGGY_OFF in the hosting settings instead, for example TWIGGY_OFF=ai,voice, and redeploy.");
  process.exit(1);
}
for (const [i, s] of SWITCHES.entries()) console.log(`${s.padEnd(7)} ${now[i] ? "OFF" : "on"}`);
