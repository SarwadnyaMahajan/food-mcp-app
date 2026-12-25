import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ATTACKS } from "@/attacks/attacks";
import { getAuth } from "@/server/auth";
import { loadProfile } from "@/server/session";
import { AuthForm } from "@/ui/AuthForm";
import { Chat } from "@/ui/Chat";
import { Avatar } from "@/ui/icons";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await (await getAuth()).api.getSession({ headers: await headers() });
  if (!session) {
    return (
      <div className="welcome">
        <section className="pitch">
          <h1>Say it. Genie orders it, safely.</h1>
          <p>Tell Genie what you feel like eating, in English or Hinglish. It finds dishes that suit your diet and allergies, shows you the bill, and orders only after you say yes.</p>
          <div className="phone">
            <div className="bar"><Avatar /><div className="who"><b>Genie</b><span>online</span></div></div>
            <ul className="sample">
              <li className="turn user"><p className="bubble">Kuch spicy under 300, no peanuts</p></li>
              <li className="turn assistant"><p className="bubble">Mysore Masala Dosa, ₹272, in 18 minutes. Shall I place it?</p></li>
              <li className="turn user"><p className="bubble">Make it two</p></li>
            </ul>
          </div>
          <Link href="/attack-lab">Watch it hold off {ATTACKS.length} attacks</Link>
        </section>
        <main className="door"><AuthForm /></main>
      </div>
    );
  }
  if (!(await loadProfile(session.user.id))) redirect("/profile");
  return <Chat name={session.user.name.split(" ")[0] ?? "there"} />;
}
