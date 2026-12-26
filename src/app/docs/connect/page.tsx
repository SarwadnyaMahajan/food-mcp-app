import type { Metadata } from "next";
import Link from "next/link";
import { mcpUrl } from "@/server/oauth";
import { Code } from "@/ui/Code";

export const metadata: Metadata = { title: "Connect an assistant, Twiggy docs", description: "Steps to connect Claude, Claude Code, Cursor, VS Code, Antigravity, Codex and other MCP apps." };

const APPS = [["claude", "Claude"], ["claude-code", "Claude Code"], ["cursor", "Cursor"], ["vs-code", "VS Code"], ["antigravity", "Antigravity"], ["codex", "Codex"], ["inspector", "MCP Inspector"], ["other", "Any other app"]] as const;
const json = (o: object) => JSON.stringify(o, null, 2);

export default function Connect() {
  const url = mcpUrl();
  const bearer = { Authorization: "Bearer YOUR_TOKEN" };
  return (
    <article>
      <h1>Connect an assistant</h1>
      <p className="lead">Add one address to your assistant, sign in, and ask it for food.</p>
      <Code label="MCP server URL">{url}</Code>

      <h2>Before you start</h2>
      <ol>
        <li><Link href="/">Open Genie</Link> and sign in. A Google or email account is best, because a guest cannot sign in again elsewhere.</li>
        <li>Answer the three questions, so your diet and allergies are known.</li>
        <li>Follow the steps for your app below.</li>
      </ol>
      <p>When a Twiggy page opens, choose what the app may do: <b>Search and order</b>, or <b>Only look</b>. Then press <b>Allow</b>.</p>
      <ul className="jump" aria-label="Apps">{APPS.map(([id, name]) => <li key={id}><a href={`#${id}`}>{name}</a></li>)}</ul>

      <h2 id="claude">Claude, on the web and desktop</h2>
      <ol>
        <li>Open <a href="https://claude.ai/customize/connectors" rel="noreferrer">claude.ai/customize/connectors</a>.</li>
        <li>Press <b>+ Add</b>, then <b>Add custom connector</b>.</li>
        <li>Paste the server URL and press <b>Continue</b>.</li>
        <li>Under <b>Sign-in method</b>, choose <b>OAuth</b> with <b>Automatic registration (DCR)</b>. Press <b>Add</b>.</li>
        <li>Connect, sign in to Twiggy and press <b>Allow</b>.</li>
        <li>In a chat, press <b>+</b>, then <b>Connectors</b>, and turn Twiggy on.</li>
      </ol>
      <p className="muted">Free Claude accounts can add one custom connector. On Team and Enterprise plans, an owner adds it in the organization settings first.</p>

      <h2 id="claude-code">Claude Code</h2>
      <ol><li>Add the server.</li></ol>
      <Code label="Terminal">{`claude mcp add --transport http twiggy ${url}`}</Code>
      <ol start={2}><li>Start <code>claude</code>, type <code>/mcp</code>, choose <b>twiggy</b> and sign in.</li></ol>
      <p>To share it with everyone in a project, put this file in the project instead:</p>
      <Code label=".mcp.json">{json({ mcpServers: { twiggy: { type: "http", url } } })}</Code>
      <p>To remove it: <code>claude mcp remove twiggy</code></p>

      <h2 id="cursor">Cursor</h2>
      <ol>
        <li>Open or create the file below. In your home folder it works everywhere, in a project folder only there.</li>
        <li>Add Twiggy and save. Restart Cursor if it does not show up.</li>
        <li>In the MCP settings, sign in when Cursor asks.</li>
      </ol>
      <Code label="~/.cursor/mcp.json">{json({ mcpServers: { twiggy: { url } } })}</Code>

      <h2 id="vs-code">VS Code</h2>
      <ol>
        <li>Open the Command Palette and run <b>MCP: Add Server</b>.</li>
        <li>Choose <b>HTTP</b>, paste the server URL and name it <code>twiggy</code>.</li>
        <li>Accept the trust question, then sign in when asked.</li>
      </ol>
      <p>Or add it to the settings file for GitHub Copilot:</p>
      <Code label="~/.copilot/mcp-config.json">{json({ mcpServers: { twiggy: { type: "http", url, tools: ["*"] } } })}</Code>

      <h2 id="antigravity">Antigravity</h2>
      <ol>
        <li>Open <b>Plugins</b>, <b>Installed</b>, <b>MCP Servers</b>, and press <b>+</b>, then <b>Custom</b>.</li>
        <li>Paste the server URL, press <b>Continue</b>, leave OAuth on <b>Automatic</b> and press <b>Add</b>.</li>
        <li>Press <b>Authenticate</b> and sign in.</li>
      </ol>
      <p>Or use the settings file:</p>
      <Code label="~/.gemini/config/mcp_config.json">{json({ mcpServers: { twiggy: { serverUrl: url } } })}</Code>

      <h2 id="codex">Codex</h2>
      <Code label="Terminal">{`codex mcp add twiggy --url ${url}\ncodex mcp login twiggy`}</Code>

      <h2 id="inspector">MCP Inspector</h2>
      <p>A test tool that shows every call. Start it, choose HTTP, paste the server URL, and either sign in or add a token.</p>
      <Code label="Terminal">npx @modelcontextprotocol/inspector</Code>

      <h2 id="other">Any other app</h2>
      <p>Any app that supports remote MCP servers over <b>Streamable HTTP</b> works. Give it the server URL. If it can sign in with OAuth, it finds everything else by itself. If not, use a token.</p>

      <h2 id="token">With a token instead</h2>
      <p>For scripts, and apps that cannot sign in.</p>
      <ol>
        <li>In <Link href="/profile">your profile</Link>, under <b>Order from Claude or Cursor</b>, choose what it may do and press <b>Create a token</b>.</li>
        <li>Copy it at once. It is shown one time and lasts 7 days.</li>
        <li>Send it with every request, as below. Treat it like a password and keep it out of shared files.</li>
      </ol>
      <Code label="Claude Code">{`claude mcp add --transport http twiggy ${url} \\\n  --header "Authorization: Bearer YOUR_TOKEN"`}</Code>
      <Code label="Cursor">{json({ mcpServers: { twiggy: { url, headers: bearer } } })}</Code>
      <Code label="Antigravity">{json({ mcpServers: { twiggy: { serverUrl: url, headers: bearer } } })}</Code>

      <h2>Try it</h2>
      <p>Ask your assistant one of these:</p>
      <ul>
        <li>&ldquo;Find me something spicy under ₹300 on Twiggy.&rdquo;</li>
        <li>&ldquo;Add two, and show me the bill.&rdquo;</li>
        <li>&ldquo;Yes, place it.&rdquo; Then: &ldquo;Where is my order?&rdquo;</li>
      </ul>
      <p>Your assistant has a cart of its own. The orders it places also show up in Genie.</p>

      <h2>Disconnect</h2>
      <p>Remove Twiggy in the app. To cut off every app and token at once, press <b>Turn off all access</b> in <Link href="/profile">your profile</Link>.</p>
      <p>Something not working? See <Link href="/docs/errors">Problems and errors</Link>.</p>
    </article>
  );
}
