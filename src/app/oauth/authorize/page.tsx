import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { checkRequest, findClient, OAuthError } from "@/core/oauth";
import { getDb } from "@/db/client";
import { getAuth, googleOn, siteUrl } from "@/server/auth";
import { mcpUrl } from "@/server/oauth";
import { loadProfile } from "@/server/session";
import { mailOn } from "@/server/mail";
import { AuthForm } from "@/ui/AuthForm";
import { Consent } from "@/ui/Consent";
import { Welcome } from "@/ui/Welcome";

export const dynamic = "force-dynamic";

const NAMES = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "resource", "state"] as const;

/** Where an assistant such as Claude sends someone to connect it. They sign in, answer the first questions if they are new, and agree. */
export default async function Authorize({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const given = await searchParams;
  const query = Object.fromEntries(NAMES.flatMap((n) => (typeof given[n] === "string" ? [[n, given[n]]] : []))) as Partial<Record<(typeof NAMES)[number], string>>;
  const box = (inside: React.ReactNode) => <main className="settings">{inside}</main>;

  let client;
  try {
    client = await findClient(await getDb(), query);
  } catch (err) {
    if (!(err instanceof OAuthError)) throw err;
    // Nothing is sent back: we cannot trust the address it gave.
    return box(<div className="form"><h1>This connection cannot continue</h1><p>{err.message}</p></div>);
  }
  let problem: OAuthError | undefined;
  try { checkRequest(query, mcpUrl()); } catch (err) { if (!(err instanceof OAuthError)) throw err; problem = err; }
  const back = (params: Record<string, string>) => {
    const to = new URL(client.redirectUri);
    for (const [k, v] of Object.entries({ ...params, ...(query.state && { state: query.state }), iss: siteUrl() })) to.searchParams.set(k, v);
    return to.href;
  };
  if (problem) redirect(back({ error: problem.code, error_description: problem.message }));

  const here = `/oauth/authorize?${new URLSearchParams(query as Record<string, string>)}`;
  const session = await (await getAuth()).api.getSession({ headers: await headers() });
  if (!session) return box(<><div className="form"><h1>Connect {client.name} to Twiggy</h1><p>Sign in first. {client.name} never sees your password.</p></div><AuthForm next={here} mail={mailOn()} google={googleOn()} /></>);
  if (!(await loadProfile(session.user.id))) return <Welcome name={session.user.name.split(" ")[0] ?? "there"} next={here} />;
  return box(<Consent app={client.name} host={new URL(client.redirectUri).host} email={/^guest-.*@example\.com$/.test(session.user.email) ? "a guest" : session.user.email} query={query} denied={back({ error: "access_denied" })} />);
}
