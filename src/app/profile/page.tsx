import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listTastes } from "@/core/tastes";
import { getDb } from "@/db/client";
import { accounts } from "@/db/schema";
import { getAuth, googleOn, siteUrl } from "@/server/auth";
import { loadProfile } from "@/server/session";
import { isGuest, mailOn } from "@/server/mail";
import { AddressBook } from "@/ui/AddressBook";
import { ConfirmEmail } from "@/ui/ConfirmEmail";
import { DataBox } from "@/ui/DataBox";
import { DeviceBox } from "@/ui/DeviceBox";
import { FamilyBook } from "@/ui/FamilyBook";
import { ConnectGoogle } from "@/ui/Google";
import { ProfileForm } from "@/ui/ProfileForm";
import { SignOut } from "@/ui/SignOut";
import { TokenBox } from "@/ui/TokenBox";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const session = await (await getAuth()).api.getSession({ headers: await headers() });
  if (!session) redirect("/");
  const p = await loadProfile(session.user.id);
  const canConnect = googleOn() && !isGuest(session.user.email)
    && !(await (await getDb()).select({ id: accounts.id }).from(accounts).where(and(eq(accounts.userId, session.user.id), eq(accounts.providerId, "google"))).limit(1)).length;
  return (
    <>
      <header className="bar"><Link className="brand" href="/">Twiggy Genie</Link>{p && <Link href="/">Back to chat</Link>}<SignOut /></header>
      <main className="settings cards">
        <div className="stack">
          <div className="form">
            <h1>{p ? "Your profile" : "Tell us what is safe for you"}</h1>
            <p>Every suggestion and order is checked against this, in our own chat and in any assistant you connect.</p>
            <ProfileForm saved={p ? { diet: p.diet, allergens: p.allergens, city: p.city, budget: p.budget, address: p.address, address_label: p.addressLabel } : null} />
          </div>
          {p && <section className="form" aria-label="Your addresses"><h2>Your addresses</h2><AddressBook /></section>}
          {p && <section className="form" aria-label="People you order for"><h2>People you order for</h2><FamilyBook /></section>}
        </div>
        <div className="stack">
          {p && mailOn() && !session.user.emailVerified && !isGuest(session.user.email) && <ConfirmEmail email={session.user.email} />}
          {p && canConnect && <ConnectGoogle email={session.user.email} />}
          {p && <TokenBox endpoint={`${siteUrl()}/mcp`} />}
          {p && <DeviceBox />}
          {p && <DataBox saved={await listTastes(await getDb(), session.user.id)} />}
        </div>
      </main>
    </>
  );
}
