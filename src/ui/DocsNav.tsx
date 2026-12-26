"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { DOC_PAGES, DOCS } from "./docs";

export function DocsMenu() {
  const here = usePathname();
  const box = useRef<HTMLDetailsElement>(null);
  const list = DOCS.map(({ group, pages }) => (
    <div key={group}><b>{group}</b><ul>{pages.map(([href, title]) => <li key={href}><Link href={href} aria-current={here === href ? "page" : undefined} onClick={() => box.current?.removeAttribute("open")}>{title}</Link></li>)}</ul></div>
  ));
  return (
    <>
      <nav className="docs-menu" aria-label="Docs">{list}</nav>
      <details className="docs-menu small" ref={box}><summary>{DOC_PAGES.find((p) => p.href === here)?.title ?? "Docs"}<span className="muted">Menu</span></summary><nav aria-label="Docs, short">{list}</nav></details>
    </>
  );
}

/** Previous and next page, in the order of the menu. */
export function DocsNext() {
  const at = DOC_PAGES.findIndex((p) => p.href === usePathname());
  const [before, after] = [DOC_PAGES[at - 1], DOC_PAGES[at + 1]];
  return (
    <nav className="docs-next" aria-label="More pages">
      {at > 0 && before && <Link href={before.href}><small>Previous</small>{before.title}</Link>}
      {after && <Link className="next" href={after.href}><small>Next</small>{after.title}</Link>}
    </nav>
  );
}
