"use client";

import type { ChatEvent, Order, Preview } from "@/agent/genie";
import type { ShownDish } from "@/agent/state";
import { MicIcon, Ticks } from "./icons";
import { clockTime } from "./time";

export type ToolStep = Extract<ChatEvent, { type: "tool" }>;
export type Turn = {
  id: string; role: "user" | "assistant" | "note"; text: string; at: string | number;
  tools?: ToolStep[]; options?: ShownDish[]; choices?: Extract<ChatEvent, { type: "choices" }>["choices"]; preview?: { preview: Preview; second: boolean }; order?: Order; answeredBy?: string; failed?: boolean; /** Place in the waiting line for the AI. */ place?: number;
  spoken?: boolean; state?: "sending" | "sent" | "read";
};

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searched safe dishes", get_menu: "Read the menu", add_to_cart: "Changed the cart", view_cart: "Checked the cart",
  preview_order: "Checked the order", place_order: "Placed the order", track_order: "Checked the order status", cancel_order: "Cancelled the order",
};
const REFUSED: Record<string, string> = { OVER_MAX_TOTAL: "over your limit", RESTAURANT_CONFLICT: "one restaurant per order", NEEDS_RECONFIRMATION: "needs a second yes", CART_CHANGED: "the cart changed", CONFIRMATION_EXPIRED: "the preview expired" };
/** Replies that end in a yes or no question get buttons, also after a reload. */
const ASKS = /(?:Shall I|Are you sure)[^?]*\?\s*$/;

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const answeredBy = (by?: string) => (!by || by === "code" || by === "rules" ? "no AI used" : `with ${by}`);

function Trace({ tools, by }: { tools: ToolStep[]; by?: string }) {
  const total = tools.reduce((sum, t) => sum + t.ms, 0);
  return (
    <details className="trace">
      <summary>{tools.length} {tools.length === 1 ? "step" : "steps"} in {total} ms, {answeredBy(by)}</summary>
      <ol>{tools.map((t, i) => <li key={i}>{TOOL_LABELS[t.name]} <span className="num">({t.name}, {t.ms} ms)</span>{!t.ok && ` refused: ${REFUSED[t.code ?? ""] ?? t.code?.toLowerCase().replaceAll("_", " ")}`}</li>)}</ol>
    </details>
  );
}

function Bill({ preview }: { preview: Preview }) {
  return (
    <section className="bill" aria-label="Order preview">
      <h3>{preview.restaurant.name}</h3>
      <table className="rows num"><tbody>
        {preview.items.map((i) => <tr key={i.dish_id}><td>{i.quantity} × {i.name}</td><td>{rupees(i.line_total)}</td></tr>)}
        <tr className="total"><td>Total</td><td>{rupees(preview.total)}</td></tr>
      </tbody></table>
      <p className="muted">To {preview.address}, in about {preview.eta_minutes} minutes</p>
    </section>
  );
}

/** One message. `live` is true for the newest one, while its buttons still mean something. */
export function Message({ turn: t, live, busy, onSend }: { turn: Turn; live: boolean; busy: boolean; onSend: (text: string) => void }) {
  if (t.role === "note") return <li className="turn note"><p>{t.text}, {clockTime(t.at)}</p></li>;
  const waiting = t.role === "assistant" && !t.text && live && busy;
  const ready = live && !busy;
  return (
    <li className={`turn ${t.role}`}>
      <div className={`bubble ${t.failed ? "error" : ""} ${waiting ? "dots" : ""}`}>
        <span className="sr">{t.role === "user" ? "You: " : "Genie: "}</span>
        {t.preview && <Bill preview={t.preview.preview} />}
        {waiting ? <span className="typing" role="status" aria-label="Genie is typing"><i /><i /><i />{t.place && <small>{t.place === 1 ? "Many people are asking. You are next." : `Many people are asking. You are number ${t.place} in line.`}</small>}</span> : <p>{t.text}</p>}
        {t.options && (
          <ol className="options">
            {t.options.map((d, i) => (
              <li key={d.id}>
                <button disabled={!ready} onClick={() => onSend(`option ${i + 1}`)}>
                  <span className="n">{i + 1}</span><b>{d.name}</b><span className="num">{rupees(d.price)}</span>
                  <small>{d.restaurant}, {d.eta} min, rated {d.rating}, spice {d.spice} of 5</small>
                </button>
              </li>
            ))}
          </ol>
        )}
        {t.choices && (
          <ul className="options choices">
            {t.choices.map((c) => <li key={c.label}><button disabled={!ready} onClick={() => onSend(c.say)}><b>{c.label}</b><small>{c.detail}</small></button></li>)}
          </ul>
        )}
        {!waiting && (
          <div className="meta">
            {!!t.tools?.length && <Trace tools={t.tools} by={t.answeredBy} />}
            {t.spoken && <span className="spoken" role="img" aria-label="Spoken"><MicIcon size={13} /></span>}
            <time dateTime={new Date(t.at).toISOString()}>{clockTime(t.at)}</time>
            {t.role === "user" && <Ticks state={t.state ?? "read"} />}
          </div>
        )}
      </div>
      {ready && (t.preview || (t.role === "assistant" && !t.options && ASKS.test(t.text))) && (
        <div className="replies">
          <button onClick={() => onSend("yes")}>{t.preview ? "Yes, place it" : "Yes"}</button>
          <button onClick={() => onSend("no")}>{t.preview ? "Not yet" : "No"}</button>
        </div>
      )}
    </li>
  );
}
