import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ATTACKS } from "@/attacks/attacks";
import { getAuth } from "@/server/auth";
import { loadProfile } from "@/server/session";
import { AuthForm } from "@/ui/AuthForm";
import { Chat } from "@/ui/Chat";
import { SignOut } from "@/ui/SignOut";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await (await getAuth()).api.getSession({ headers: await headers() });
  if (!session) {
    return (
      <div className="welcome">
        <section className="pitch">
          <h1>Say it. Genie orders it, safely.</h1>
          <p>Tell Genie what you feel like eating, in English or Hinglish. It finds dishes that suit your diet and allergies, shows you the bill, and orders only after you say yes.</p>
          <ul className="sample">
            <li className="you">Kuch spicy under 300, no peanuts</li>
            <li className="genie">Mysore Masala Dosa, ₹272, in 18 minutes. Shall I place it?</li>
            <li className="you">Make it two</li>
          </ul>
          <Link href="/attack-lab">Watch it hold off {ATTACKS.length} attacks</Link>
        </section>
        <main className="door"><AuthForm /></main>
      </div>
    );
  }
  if (!(await loadProfile(session.user.id))) redirect("/profile");
  return (
    <div className="app">
      <header className="bar"><Link className="brand" href="/">Twiggy Genie</Link><Link href="/attack-lab">Attack Lab</Link><Link href="/profile">Profile</Link><SignOut /></header>
      <Chat name={session.user.name.split(" ")[0] ?? "there"} />
    </div>
  );
}
