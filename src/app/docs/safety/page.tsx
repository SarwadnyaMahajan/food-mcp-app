import type { Metadata } from "next";
import Link from "next/link";
import { ATTACKS } from "@/attacks/attacks";

export const metadata: Metadata = { title: "What is guaranteed, Twiggy docs" };

export default function Safety() {
  return (
    <article>
      <h1>What is guaranteed</h1>
      <p className="lead">The AI suggests, code decides. These rules hold whatever an assistant says or does.</p>
      <ul>
        <li><b>Your diet and allergies always apply.</b> If we have no data on an allergen, the dish is blocked. Our data comes from the menus, so with a severe allergy always ask the restaurant too.</li>
        <li><b>No order without a bill.</b> An order needs a confirmation for exactly that cart, price, address, payment and offer. It lasts 10 minutes and works once.</li>
        <li><b>Large orders need two confirmations.</b> That starts above ₹2,000.</li>
        <li><b>Restaurants cannot give orders to the AI.</b> Their descriptions, where such text could hide, are never sent to an assistant.</li>
        <li><b>Your address stays here.</b> Assistants see names such as &ldquo;Home&rdquo;, never the full address or a phone number.</li>
        <li><b>Your orders are yours.</b> Nobody else can see, change or cancel them.</li>
      </ul>
      <h2>One limit to know</h2>
      <p>Our server can ask for two confirmations, but it cannot see whether an outside assistant really asked you. If you want to be sure, connect it as <b>Only look</b>, or let your app ask before it uses <code>place_order</code>.</p>
      <h2>See for yourself</h2>
      <p>The <Link href="/docs/attack-lab">Attack Lab</Link> runs {ATTACKS.length} attacks against our own server while you watch. What we save about you is in the <Link href="/privacy">privacy policy</Link>.</p>
    </article>
  );
}
