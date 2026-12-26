import type { Metadata } from "next";
import Link from "next/link";
import { KEEP_DAYS } from "@/server/cleanup";

export const metadata: Metadata = { title: "Privacy, Twiggy Genie", description: "What Twiggy Genie saves about you, who else sees it, and how to delete it." };

/** Keep this true: when the app saves something new or sends it somewhere new, this page changes with it. */
export default function PrivacyPage() {
  return (
    <>
      <header className="bar"><Link className="brand" href="/">Twiggy Genie</Link><Link href="/">Home</Link></header>
      <main className="settings">
        <article className="form policy">
          <h1>Privacy policy</h1>
          <p className="muted">Last changed on 26 December 2026</p>
          <p>Twiggy Genie is a demo food ordering app made for a hackathon. No real food is delivered and no money is taken. We do not sell your data and we show no ads.</p>

          <h2>What we save</h2>
          <ul>
            <li><b>Your account:</b> name, email, and a scrambled form of your password that cannot be read back.</li>
            <li><b>What you tell us for ordering:</b> diet, allergies, budget, addresses, tastes, and the name and phone number of anyone you send food to.</li>
            <li><b>People you order for:</b> the name, diet and allergies you write on their card. Please ask them first.</li>
            <li><b>What you do here:</b> chats, carts, orders, ratings and messages to customer care.</li>
            <li><b>Sign-ins:</b> the network address and browser of each device, so you can see your devices and sign them out. A cookie keeps you signed in. We use no tracking cookies.</li>
          </ul>

          <h2>If you sign in with Google</h2>
          <p>Google tells us your name, your email address and an account number that lets us recognise you. We use them only to create your account and sign you in. We do not save your photo or any key to your Google account, and we cannot see your mail, contacts or files. We never send this information to an AI model or use it for ads.</p>

          <h2>Who else handles your data</h2>
          <ul>
            <li><b>Hosting and storage:</b> Vercel runs the site, Neon holds the database, and Upstash counts requests to stop abuse, using scrambled ids.</li>
            <li><b>AI models:</b> some chat messages go to Google Gemini, Groq or OpenRouter. Your saved name, email, address, diet and allergies are never sent. Phone numbers, emails, card numbers and most addresses you type are hidden first, but a name or a loosely written address can slip through. On free plans, these companies may use what they receive to improve their products.</li>
            <li><b>Voice:</b> if you use the microphone or listen to replies, ElevenLabs handles the recording and the text of the reply. We do not keep recordings.</li>
            <li><b>Monitoring:</b> LangSmith gets timings and the names of steps, not your messages.</li>
            <li><b>Email:</b> if we send you an email, it goes through our mail provider.</li>
            <li><b>Assistants you connect,</b> such as Claude: they can see dishes, your cart, your orders and the names of saved addresses and people, never the full address or a phone number. You can disconnect them in your profile.</li>
            <li><b>Friends in a group order:</b> they see your first name and the shared cart.</li>
          </ul>

          <h2>How long we keep it</h2>
          <p>Chats are deleted after {KEEP_DAYS} days without use. The rest stays until you delete your account.</p>

          <h2>Your choices</h2>
          <p>In <Link href="/profile">your profile</Link> you can change what we saved, download it, or delete your account. Deleting removes your profile, chats and orders from our database at once. You can also remove our access in your Google account settings.</p>

          <h2>Questions</h2>
          <p>Write to us through <a href="https://github.com/SarwadnyaMahajan/food-mcp-app/issues" rel="noreferrer">the project page on GitHub</a>. Everyone can read it, so leave out personal details.</p>
        </article>
      </main>
    </>
  );
}
