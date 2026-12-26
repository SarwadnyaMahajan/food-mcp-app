import type { Metadata } from "next";
import { Code } from "@/ui/Code";

export const metadata: Metadata = { title: "Run it yourself, Twiggy docs" };

const REPO = "https://github.com/SarwadnyaMahajan/food-mcp-app";
const ENV: [string, string][] = [
  ["DATABASE_URL", "Postgres, for example a free Neon project. Empty: a small database inside the project folder."],
  ["GOOGLE_GENERATIVE_AI_API_KEY", "Gemini. _2, _3 and _4 are optional extra keys."],
  ["GROQ_API_KEY, OPENROUTER_API_KEY", "Models that step in when Gemini does not answer."],
  ["ELEVENLABS_API_KEY", "Voice. Empty: no microphone button."],
  ["UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN", "Limits shared by all servers. Empty: each server counts by itself."],
  ["BETTER_AUTH_SECRET", "Signs logins. A long random text. Set it on a live site."],
  ["GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET", "The Google button. The return address is your site plus /api/auth/callback/google."],
  ["SMTP_URL, MAIL_FROM", "Emails for a new password."],
  ["CARE_DESK_KEY", "Opens /desk, where a person answers help tickets. At least 24 characters."],
  ["LANGSMITH_API_KEY", "Timings of every reply in LangSmith."],
  ["TWIGGY_OFF", "Switches parts off, for example ai,voice or orders."],
];

export default function SelfHost() {
  return (
    <article>
      <h1>Run it yourself</h1>
      <p className="lead">The code is open. It runs on your computer without any account or key.</p>
      <h2>On your computer</h2>
      <p>You need Node 22 or newer.</p>
      <Code label="Terminal">{`git clone ${REPO}.git\ncd food-mcp-app\nnpm ci\nnpm run db:migrate\nnpm run db:seed\nnpm run dev`}</Code>
      <p>Open <code>http://localhost:3000</code>. The MCP server is at <code>http://localhost:3000/mcp</code>. Claude on the web cannot reach your computer, but Claude Code, Cursor and MCP Inspector can.</p>
      <h2>Settings</h2>
      <p>All are optional. Copy <code>.env.example</code> to <code>.env</code> and fill in what you need. Never put real values in Git.</p>
      <table className="facts"><tbody>{ENV.map(([k, v]) => <tr key={k}><th scope="row"><code>{k}</code></th><td>{v}</td></tr>)}</tbody></table>
      <h2>Check it</h2>
      <Code label="Terminal">{`npm test\nnpm run attack http://localhost:3000`}</Code>
      <p>How it is built, and why: <a href={REPO} rel="noreferrer">the project on GitHub</a>.</p>
    </article>
  );
}
