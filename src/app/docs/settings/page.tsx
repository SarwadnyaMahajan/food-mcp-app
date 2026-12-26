import type { Metadata } from "next";
import Link from "next/link";
import { CITY_CENTRES } from "@/core/constants";
import { siteUrl } from "@/server/auth";
import { mcpUrl } from "@/server/oauth";
import { Code } from "@/ui/Code";

export const metadata: Metadata = { title: "URLs and settings, Twiggy docs" };

const Facts = ({ rows }: { rows: [string, React.ReactNode][] }) => <table className="facts"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table>;

export default function Settings() {
  const [url, site] = [mcpUrl(), siteUrl()];
  return (
    <article>
      <h1>URLs and settings</h1>
      <p className="lead">Most apps need only the first line. The rest is for apps that ask, and for people who build their own.</p>

      <h2>Connection</h2>
      <Facts rows={[
        ["Server URL", <code key="u">{url}</code>],
        ["Transport", "Streamable HTTP. In some apps it is called HTTP or remote. Not stdio, not SSE."],
        ["Sign-in", "OAuth 2.1, or a token"],
        ["Header for a token", <code key="h">Authorization: Bearer YOUR_TOKEN</code>],
        ["Client ID and secret", "Leave both empty. The app registers itself."],
      ]} />

      <h2>OAuth</h2>
      <p>Apps find these by themselves, starting from the server URL.</p>
      <Facts rows={[
        ["Protected resource", <code key="a">{site}/.well-known/oauth-protected-resource/mcp</code>],
        ["Server details", <code key="b">{site}/.well-known/oauth-authorization-server</code>],
        ["Authorize", <code key="c">{site}/oauth/authorize</code>],
        ["Token", <code key="d">{site}/oauth/token</code>],
        ["Register", <code key="e">{site}/oauth/register</code>],
        ["PKCE", "Required, S256"],
        ["Return address", "https, http on your own computer, or the Cursor, VS Code and Claude desktop apps"],
      ]} />

      <h2>What an app may do</h2>
      <Facts rows={[
        ["Search and order", <><code>look order</code>. All tools.</>],
        ["Only look", <><code>look</code>. Search, menus, the cart and tracking. The other tools are not even listed.</>],
      ]} />
      <p>The person signing in decides, not the app.</p>

      <h2>How long things last</h2>
      <Facts rows={[
        ["Signed-in app", "8 hours, then renewed by itself. After 30 days without use, sign in again."],
        ["Token from the profile", "7 days. A new one turns off the old one."],
        ["Confirmation of a bill", "10 minutes, for exactly that cart, price and address. Works once."],
      ]} />

      <h2>Limits</h2>
      <Facts rows={[
        ["Calls", "300 a minute per person"],
        ["Wrong or missing tokens", "60 a minute per network address"],
        ["Dishes", "At most 50 of one dish"],
        ["Planned orders", "Up to 2 days ahead"],
        ["Second yes", "Totals above ₹2,000, before any offer"],
        ["Cities", Object.keys(CITY_CENTRES).join(", ")],
      ]} />

      <h2>Test without an account</h2>
      <p>This makes a throwaway customer and returns a token for it. Useful for automated tests.</p>
      <Code label="1. Get a token">{`curl -X POST ${site}/api/eval/token \\\n  -H "content-type: application/json" \\\n  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`}</Code>
      <Code label="2. Search with it">{`curl -X POST ${url} \\\n  -H "authorization: Bearer YOUR_TOKEN" \\\n  -H "content-type: application/json" \\\n  -H "accept: application/json, text/event-stream" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_restaurants","arguments":{"query":"dosa","max_price":300}}}'`}</Code>
      <p>All tools and what you can send them: <Link href="/docs/tools">Tools</Link>.</p>
    </article>
  );
}
