import { createSharedLimiter } from "./rate-limit";

/** Account emails, sent through any ordinary mailbox. Without SMTP_URL and MAIL_FROM nothing is sent and the pages hide what needs it. */
export const mailOn = () => !!process.env.SMTP_URL && !!process.env.MAIL_FROM;

/** Guests get a made-up address that belongs to nobody. */
export const isGuest = (email: string) => /^guest-.*@example\.com$/i.test(email);

/** Nobody can fill a stranger's inbox through us. */
const allow = createSharedLimiter("mail", 3, 3_600_000);

/** Never throws, and never tells the browser what happened, because that would show which addresses have an account. */
export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  if (!mailOn() || isGuest(to) || !(await allow(to.toLowerCase()))) return;
  try {
    const { createTransport } = await import("nodemailer");
    await createTransport({ url: process.env.SMTP_URL!, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 }).sendMail({ from: process.env.MAIL_FROM!, to, subject, text });
  } catch (err) {
    // The code only: the message can hold the address.
    console.error(JSON.stringify({ level: "error", source: "mail", code: (err as { code?: string }).code ?? "unknown" }));
  }
}
