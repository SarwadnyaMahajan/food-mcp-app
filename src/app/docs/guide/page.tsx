import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Using Genie, Twiggy docs" };

const SAY: [string, string][] = [
  ["Find food", "something spicy under 300 in 30 minutes"],
  ["In Hinglish or Hindi", "kuch meetha dikhao"],
  ["Change the order", "make it two"],
  ["Order the usual", "my usual"],
  ["Repeat with a change", "same as last time but make it 2"],
  ["Order for later", "send it tomorrow at 1 pm"],
  ["Order for family", "a dosa for Mom"],
  ["Tell the kitchen", "note for the chef: less oil"],
  ["Track it", "where is my order"],
  ["Get help", "talk to customer care"],
  ["Rate it", "5 stars"],
];

export default function Guide() {
  return (
    <article>
      <h1>Using Genie</h1>
      <p className="lead">Say what you want. Genie finds dishes that are safe for you, shows the bill, and orders only after you say yes.</p>

      <h2>Your first order</h2>
      <ol>
        <li>On the <Link href="/">home page</Link>, sign in with Google or an email address, or choose <b>Try it without an account</b>.</li>
        <li>Answer three short questions: what you eat, your allergies, and where to deliver. Genie asks only once.</li>
        <li>Type or say what you feel like eating, and pick a dish.</li>
        <li>Check the bill. Slide to order, or answer <b>yes</b>. Above ₹2,000, Genie asks a second time.</li>
        <li>Follow the order in the chat. It moves faster than real life, because this is a demo.</li>
      </ol>

      <h2>Things you can say</h2>
      <table className="facts"><tbody>{SAY.map(([what, say]) => <tr key={what}><th scope="row">{what}</th><td>&ldquo;{say}&rdquo;</td></tr>)}</tbody></table>

      <h2>Speaking</h2>
      <p>Tap the microphone and speak for up to 15 seconds, in Hindi, English or a mix. Genie answers aloud. An order above ₹2,000 needs its second yes typed, because a microphone can mishear.</p>

      <h2>Your settings</h2>
      <p>All of these are in <Link href="/profile">your profile</Link>.</p>
      <table className="facts"><tbody>
        <tr><th scope="row">Diet and allergies</th><td>Checked for every dish and every order. Saying &ldquo;I am allergic to milk&rdquo; in the chat adds one. Removing one is done only in the profile.</td></tr>
        <tr><th scope="row">Addresses</th><td>Save several, also for other people with their name and phone number. Assistants see only names such as &ldquo;Office&rdquo;.</td></tr>
        <tr><th scope="row">People you order for</th><td>Up to 8 cards. A meal for someone follows their card and your own rules together.</td></tr>
        <tr><th scope="row">Usual budget</th><td>Used when you do not name a price.</td></tr>
        <tr><th scope="row">Assistants</th><td>Make a token, or turn off all access.</td></tr>
        <tr><th scope="row">Devices</th><td>See where you are signed in, and sign out everywhere else.</td></tr>
        <tr><th scope="row">Your data</th><td>Download it or delete your account.</td></tr>
      </tbody></table>

      <h2>Order with friends</h2>
      <p>Put a dish in the cart, press <b>Order with friends</b> and share the link. Each friend sees only dishes that suit both of you. Only you can place the order.</p>

      <h2>Full screen and home screen</h2>
      <ul>
        <li>The square button at the top of the chat hides the browser. Press it again, or Esc, to leave.</li>
        <li>On an iPhone, choose <b>Share</b>, then <b>Add to Home Screen</b>. On Android and laptops, choose <b>Install</b> in the browser menu.</li>
      </ul>
    </article>
  );
}
