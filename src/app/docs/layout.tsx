import Link from "next/link";
import type { ReactNode } from "react";
import { DocsMenu, DocsNext } from "@/ui/DocsNav";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="bar docs-bar"><Link className="brand" href="/">Twiggy Genie</Link><Link href="/docs">Docs</Link><Link href="/">Open Genie</Link></header>
      <div className="docs">
        <DocsMenu />
        <main>{children}<DocsNext /></main>
      </div>
    </>
  );
}
