import type { Metadata } from "next";
import Link from "next/link";
import type { ErrorCode } from "@/core/errors";
import { mcpUrl } from "@/server/oauth";

export const metadata: Metadata = { title: "Problems and errors, Twiggy docs" };

/** Every code an assistant can meet. A new code without a line here fails the type check. */
const CODES: Record<Exclude<ErrorCode, "VOICE_OFF">, string> = {
  UNAUTHORIZED: "No valid sign-in or token. Connect again, or make a new token.",
  READ_ONLY: "This app may only look. Connect again and choose Search and order.",
  PROFILE_MISSING: "Answer the first questions on the site.",
  FORBIDDEN: "The call came from a web page on another site.",
  RATE_LIMITED: "Too many calls. Wait a minute.",
  OVERLOADED: "Many people at once. Try again in a few seconds.",
  BUSY: "Another change to the same cart is still running. Try again.",
  INVALID_INPUT: "A setting is missing or wrong. The message says which.",
  UNSUPPORTED_CITY: "We do not deliver in that city.",
  NOT_FOUND: "No such dish, restaurant, address, person or order.",
  ALLERGEN_BLOCKED: "The dish contains something you or the person eating must avoid.",
  ALLERGEN_UNVERIFIED: "We have no data on that allergen, so we do not guess.",
  DIET_BLOCKED: "The dish does not fit the diet.",
  RESTAURANT_CLOSED: "Closed now, or at the time you chose.",
  OUT_OF_DELIVERY_AREA: "Too far from the delivery address.",
  RESTAURANT_CONFLICT: "One order comes from one restaurant. Empty the cart first, if you agree.",
  CART_EMPTY: "Add a dish first.",
  CART_CHANGED: "Something changed after the bill. Look at a new bill.",
  OVER_MAX_TOTAL: "The total is above the limit you set.",
  OFFER_NOT_USABLE: "The offer does not exist or the order is too small for it.",
  TIME_NOT_POSSIBLE: "The food cannot arrive at that time. Choose another.",
  CONFIRMATION_INVALID: "That confirmation is not yours or does not exist. Ask for the bill again.",
  CONFIRMATION_EXPIRED: "The bill is older than 10 minutes. Ask for it again.",
  CONFIRMATION_USED: "That bill was already ordered. It is not ordered twice.",
  NEEDS_RECONFIRMATION: "Above ₹2,000. Say yes a second time.",
  NOT_CANCELLABLE: "The kitchen has already started.",
  NOTHING_TO_FIX: "The order itself shows no such problem yet, for example it is not late.",
  ORDERS_PAUSED: "Ordering is paused for everyone for now.",
};

export default function Errors() {
  return (
    <article>
      <h1>Problems and errors</h1>
      <h2>When it does not connect</h2>
      <h3>The app says 401 or &ldquo;needs authentication&rdquo;</h3>
      <p>That is normal before you sign in. Start the sign-in in your app. In Claude Code, type <code>/mcp</code>. If you use a token, check that it is younger than 7 days and that the word <code>Bearer</code> and one space stand before it.</p>
      <h3>The app cannot find the server</h3>
      <p>The address must be exactly <code>{mcpUrl()}</code>, with <code>/mcp</code> at the end and no slash after it. Choose HTTP or Streamable HTTP, not SSE or stdio.</p>
      <h3>&ldquo;We do not know this app&rdquo;</h3>
      <p>The app saved an old registration. Remove Twiggy in the app and add it again.</p>
      <h3>It asks for a client ID</h3>
      <p>Leave it empty and choose automatic registration. If the app insists, use a <Link href="/docs/connect#token">token</Link>.</p>
      <h3>It finds food but cannot order</h3>
      <p>You chose <b>Only look</b>. Remove the connection, connect again and choose <b>Search and order</b>.</p>
      <h3>It worked yesterday</h3>
      <p>Did you press <b>Turn off all access</b>, or get a new password? Both end every connection. Sign in again.</p>
      <h3>The cart is empty in Genie</h3>
      <p>Each chat and each assistant has its own cart. Placed orders are shared.</p>

      <h2>Error codes</h2>
      <p>A refused call changes nothing. It returns one of these codes, a message and what to do next.</p>
      <table className="facts"><tbody>{Object.entries(CODES).map(([code, text]) => <tr key={code}><th scope="row"><code>{code}</code></th><td>{text}</td></tr>)}<tr><th scope="row"><code>INTERNAL</code></th><td>Our mistake. Nothing was changed. Try again.</td></tr></tbody></table>
    </article>
  );
}
