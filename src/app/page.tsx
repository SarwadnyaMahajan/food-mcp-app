import { headers } from "next/headers";
import Link from "next/link";
import { ATTACKS } from "@/attacks/attacks";
import { getAuth, googleOn } from "@/server/auth";
import { loadProfile } from "@/server/session";
import { mailOn } from "@/server/mail";
import { AuthForm } from "@/ui/AuthForm";
import { ChatScreen } from "@/ui/ChatScreen";
import { Film } from "@/ui/Film";
import { Mark } from "@/ui/koko/Mark";
import { Sample } from "@/ui/Sample";
import { Welcome } from "@/ui/Welcome";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await (await getAuth()).api.getSession({ headers: await headers() });
  if (!session) {
    return (
      <div className="welcome">
        <section className="pitch">
          <h1>Say it. Genie orders it, <Mark>safely.</Mark></h1>
          <p>Tell Genie what you feel like eating, in English or Hinglish. It finds dishes that suit your diet and allergies, shows you the bill, and orders <Mark type="underline">only after you say yes</Mark>.</p>
          <a className="btn main start" href="#start">Get started</a>
          <Sample />
          <div className="more"><Film /><Link href="/attack-lab">Watch it hold off {ATTACKS.length} attacks</Link></div>
        </section>
        <main className="door" id="start"><AuthForm mail={mailOn()} google={googleOn()} /></main>
      </div>
    );
  }
  const name = session.user.name.split(" ")[0] ?? "there";
  const profile = await loadProfile(session.user.id);
  if (!profile) return <Welcome name={name} />;
  return <ChatScreen name={name} diet={profile.diet} allergens={profile.allergens} />;
}
