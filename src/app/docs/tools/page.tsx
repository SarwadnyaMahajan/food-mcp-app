import type { Metadata } from "next";
import Link from "next/link";
import { toolDocs } from "@/mcp/server";

export const metadata: Metadata = { title: "Tools, Twiggy docs", description: "Every MCP tool of Twiggy Genie and the settings it takes." };

/** Settings whose name says it all to an assistant, but not to a reader. */
const EXTRA: Record<string, string> = { veg_only: "Only vegetarian dishes.", order_id: "The order number, for example from track_order." };

/** Read from the server's own code, so this page cannot say something else than the tools do. */
export default function Tools() {
  const tools = toolDocs();
  return (
    <article>
      <h1>Tools</h1>
      <p className="lead">An assistant can use these {tools.length} tools. It picks them by itself. You only talk to it.</p>
      <h2>The usual order</h2>
      <p><code>search_restaurants</code>, <code>add_to_cart</code>, <code>preview_order</code>, then a clear yes from you, then <code>place_order</code> and <code>track_order</code>.</p>
      <ul className="jump" aria-label="Tools">{tools.map((t) => <li key={t.name}><a href={`#${t.name}`}>{t.name}</a></li>)}</ul>
      {tools.map((t) => (
        <section key={t.name} className="tool">
          <h2 id={t.name}><code>{t.name}</code></h2>
          <p className="muted">{t.title}. {t.readOnly ? "Only looks." : "Changes something, so it is missing for apps that may only look."}</p>
          <p>{t.description}</p>
          {t.inputs.length > 0 ? (
            <table className="facts"><tbody>{t.inputs.map((i) => <tr key={i.name}><th scope="row"><code>{i.name}</code><small>{i.type}{i.required ? ", required" : ""}</small></th><td>{i.about || EXTRA[i.name]}</td></tr>)}</tbody></table>
          ) : <p>Takes no settings.</p>}
        </section>
      ))}
      <p>A refused call returns a <code>code</code>, a plain message and a next step. See <Link href="/docs/errors">Problems and errors</Link>.</p>
    </article>
  );
}
