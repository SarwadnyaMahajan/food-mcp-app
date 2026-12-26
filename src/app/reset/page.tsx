import type { Metadata } from "next";
import Link from "next/link";
import { ResetForm } from "@/ui/ResetForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New password, Twiggy Genie", robots: { index: false } };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return (
    <>
      <header className="bar"><Link className="brand" href="/">Twiggy Genie</Link></header>
      <main className="settings"><ResetForm token={typeof token === "string" && /^[\w-]{10,100}$/.test(token) ? token : ""} /></main>
    </>
  );
}
