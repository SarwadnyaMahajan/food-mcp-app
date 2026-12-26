import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuth, googleOn } from "@/server/auth";
import { loadProfile } from "@/server/session";
import { mailOn } from "@/server/mail";
import { AuthForm } from "@/ui/AuthForm";
import { GroupOrder } from "@/ui/GroupOrder";
import { ProfileForm } from "@/ui/ProfileForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Group order", robots: { index: false } };

export default async function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9_-]{16}$/.test(code)) notFound();
  const here = `/group/${code}`;
  const session = await (await getAuth()).api.getSession({ headers: await headers() });
  const profile = session && (await loadProfile(session.user.id));
  return (
    <>
      <header className="bar"><Link className="brand" href="/">Twiggy Genie</Link>{profile && <Link href="/">Your own chat</Link>}</header>
      <main className="settings">
        {profile ? <GroupOrder code={code} /> : (
          <div className="form">
            <h1>A friend invited you to order together</h1>
            <p>{session ? "First tell us what is safe for you, so you only see dishes you can eat." : "Sign in or continue as a guest, so you only see dishes you can eat."}</p>
            {session ? <ProfileForm saved={null} next={here} /> : <AuthForm next={here} mail={mailOn()} google={googleOn()} />}
          </div>
        )}
      </main>
    </>
  );
}
