import type { Metadata } from "next";
import Link from "next/link";
import { mcpUrl } from "@/server/oauth";
import { Code } from "@/ui/Code";

export const metadata: Metadata = { title: "Docs, Twiggy Genie", description: "How to order with Genie, and how to connect Claude, Cursor and other assistants." };

export default function DocsHome() {
  return (
    <article>
      <h1>Twiggy Genie docs</h1>
      <p className="lead">Genie orders food from a chat. You can use our own chat, or connect the assistant you already have. The same safety rules apply in both.</p>
      <p>This is a demo made for a hackathon: no real food is delivered and no money is taken.</p>

      <h2>Connect in a minute</h2>
      <p>This is the only address an assistant needs. It asks you to sign in the first time.</p>
      <Code label="MCP server URL">{mcpUrl()}</Code>
      <p>With Claude Code, it is one line. Then type <code>/mcp</code> to sign in.</p>
      <Code label="Terminal">{`claude mcp add --transport http twiggy ${mcpUrl()}`}</Code>
      <p><Link href="/docs/connect">Steps for Claude, Cursor, VS Code and others</Link></p>

      <h2>Where to go next</h2>
      <ul className="cards">
        <li><Link href="/docs/guide">Using Genie</Link><p>Order, plan for later, order for family and with friends.</p></li>
        <li><Link href="/docs/connect">Connect an assistant</Link><p>Step by step, one app at a time.</p></li>
        <li><Link href="/docs/tools">Tools</Link><p>What an assistant can do here, and each setting it can send.</p></li>
        <li><Link href="/docs/attack-lab">Attack Lab</Link><p>Press a button and watch our server hold off real attacks.</p></li>
      </ul>
    </article>
  );
}
