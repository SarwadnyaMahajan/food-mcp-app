import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { careDeskOpen } from "@/core/support";
import { CareDesk } from "@/ui/CareDesk";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Care desk, Twiggy Genie", robots: { index: false } };

/** Without a key set by the operator, this page does not exist. */
export default function DeskPage() {
  if (!careDeskOpen()) notFound();
  return (
    <>
      <header className="bar"><Link className="brand" href="/">Twiggy Genie</Link></header>
      <main className="settings"><CareDesk /></main>
    </>
  );
}
