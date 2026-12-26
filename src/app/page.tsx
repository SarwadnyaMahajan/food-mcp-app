import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ATTACKS } from "@/attacks/attacks";
import { getAuth } from "@/server/auth";
import { loadProfile } from "@/server/session";
import { AuthForm } from "@/ui/AuthForm";
import { ChatScreen } from "@/ui/ChatScreen";
import { Film } from "@/ui/Film";
import { Sample } from "@/ui/Sample";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await (await getAuth()).api.getSession({ headers: await headers() });
  if (!session) {
    return (
      <div className="welcome">
        <section className="pitch">
          <h1>Say it. Genie orders it, safely.</h1>
          <p>Tell Genie what you feel like eating, in English or Hinglish. It finds dishes that suit your diet and allergies, shows you the bill, and orders only after you say yes.</p>
          <Sample />
          <div className="more"><Film /><Link href="/attack-lab">Watch it hold off {ATTACKS.length} attacks</Link></div>
        </section>
        <main className="door"><AuthForm /></main>
      </div>
    );
  }
  if (!(await loadProfile(session.user.id))) redirect("/profile");
  return <ChatScreen name={session.user.name.split(" ")[0] ?? "there"} />;
}
