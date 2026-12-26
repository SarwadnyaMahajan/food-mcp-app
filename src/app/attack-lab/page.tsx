import type { Metadata } from "next";
import Link from "next/link";
import { ATTACKS } from "@/attacks/attacks";
import { cachedAudit } from "@/audit/cached";
import { AttackLab } from "@/ui/AttackLab";
import { Smooth } from "@/ui/Smooth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Attack Lab, Twiggy Genie" };

export default async function AttackLabPage() {
  const audit = await cachedAudit().catch(() => null);
  return (
    <>
      <header className="bar"><Link className="brand" href="/">Twiggy Genie</Link><Link href="/">Chat</Link></header>
      <main className="lab">
        <section>
          <h1>Try to break it</h1>
          <p>Genie’s rules live in code, not in a prompt. This page attacks our own MCP server with throwaway accounts and shows what it answers. Nothing here is staged: the calls go through the same endpoint code that serves outside assistants.</p>
          <Smooth><AttackLab attacks={ATTACKS.map(({ id, title, attempt }) => ({ id, title, attempt }))} /></Smooth>
        </section>
        <section>
          <h2>Every order, checked again</h2>
          {audit ? (
            <>
              <p>A separate check, which shares no code with the ordering rules, reads all <b className="num">{audit.orders.toLocaleString("en-IN")}</b> orders in the database. {audit.clean ? "It found nothing wrong." : "It found problems."}</p>
              <table className="rows audit num"><tbody>
                {audit.checks.map((c) => <tr key={c.id} className={c.count ? "error" : ""}><td>{c.label}</td><td>{c.count}</td></tr>)}
              </tbody></table>
            </>
          ) : <p className="error">The check could not run just now. Please reload in a minute.</p>}
        </section>
      </main>
    </>
  );
}
