"use client";

import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import type { ChatEvent, Order, Preview } from "@/agent/genie";
import type { ShownDish } from "@/agent/state";
import { DemoQr } from "./DemoQr";
import { MicIcon, Ticks } from "./icons";
import { OrderCard } from "./koko/OrderCard";
import { Roll } from "./koko/Roll";
import { SlideToConfirm } from "./koko/SlideToConfirm";
import { whenLabel } from "@/core/schedule";
import { eaters, rupees } from "./order";
import { clockTime } from "./time";

export type ToolStep = Extract<ChatEvent, { type: "tool" }>;
export type Turn = {
  id: string; role: "user" | "assistant" | "care" | "note"; text: string; at: string | number;
  tools?: ToolStep[]; options?: ShownDish[]; choices?: Extract<ChatEvent, { type: "choices" }>["choices"]; preview?: { preview: Preview; second: boolean }; order?: Order; answeredBy?: string; failed?: boolean; /** Place in the waiting line for the AI. */ place?: number;
  spoken?: boolean; state?: "sending" | "sent" | "read";
};

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searched safe dishes", get_menu: "Read the menu", add_to_cart: "Changed the cart", view_cart: "Checked the cart",
  preview_order: "Checked the order", place_order: "Placed the order", track_order: "Checked the order status", cancel_order: "Cancelled the order",
  contact_support: "Told customer care", rate_order: "Saved your rating",
};
const REFUSED: Record<string, string> = { OVER_MAX_TOTAL: "over your limit", RESTAURANT_CONFLICT: "one restaurant per order", NEEDS_RECONFIRMATION: "needs a second yes", CART_CHANGED: "the cart changed", CONFIRMATION_EXPIRED: "the preview expired", NOTHING_TO_FIX: "nothing to do", TIME_NOT_POSSIBLE: "not possible then" };
/** Replies that end in a yes or no question get buttons, also after a reload. */
const ASKS = /(?:(?:Shall I|Are you sure)[^?]*|\bdoon)\?\s*$/;

/** Saved messages have the database's number, new ones a random id. */
export const isNew = (t?: Turn) => !!t && !/^\d+$/.test(t.id);
/** A new message grows out of its own corner. Messages from an opened chat are simply there. */
const arrive = (fresh: boolean, side: "left" | "right" | "center") => ({ initial: fresh && { opacity: 0, y: 12, scale: 0.94 }, animate: { opacity: 1, y: 0, scale: 1 }, style: { originX: side === "left" ? 0 : side === "right" ? 1 : 0.5, originY: 0 } });
/** Rows follow each other quickly. A long menu does not take longer than a short one. */
const row = (i: number) => ({ initial: { opacity: 0, x: -8 }, animate: { opacity: 1, x: 0 }, transition: { delay: Math.min(i, 8) * 0.04 } });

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
        {preview.discount > 0 && <tr><td>Offer {preview.offer_code}</td><td>−{rupees(preview.discount)}</td></tr>}
        <tr className="total"><td>Total</td><td>{rupees(preview.total)}</td></tr>
      </tbody></table>
      <p className="muted">To {preview.address}, {preview.deliver_at ? whenLabel(preview.deliver_at) : `in about ${preview.eta_minutes} minutes`}</p>
      {preview.for_people.length > 0 && <p className="muted">{eaters(preview.for_people)}</p>}
      {preview.note_to_chef && <p className="muted">Note for the chef: {preview.note_to_chef}</p>}
      <p className="muted">{preview.payment === "cash" ? "Cash on delivery" : "UPI, demo"}</p>
      {preview.payment === "upi_demo" && <DemoQr total={preview.total} />}
    </section>
  );
}

/** One message. `order` is the newest news about the order, which its card follows. `live` is true for the newest one, while its buttons still mean something. */
export function Message({ turn: t, order, live, busy, onSend }: { turn: Turn; order: Order | null; live: boolean; busy: boolean; onSend: (text: string) => void }) {
  const fresh = isNew(t);
  if (t.role === "note") return <m.li className="turn note" {...arrive(fresh, "center")}><p>{t.text}, {clockTime(t.at)}</p></m.li>;
  if (t.role === "care") {
    return (
      <m.li className="turn assistant care" {...arrive(fresh, "left")}>
        <div className="bubble"><b className="from">Customer care, a person</b><p>{t.text}</p><div className="meta"><time dateTime={new Date(t.at).toISOString()}>{clockTime(t.at)}</time></div></div>
      </m.li>
    );
  }
  const waiting = t.role === "assistant" && !t.text && live && busy;
  const ready = live && !busy;
  return (
    <m.li className={`turn ${t.role}`} {...arrive(fresh, t.role === "user" ? "right" : "left")}>
      <div className={`bubble ${t.failed ? "error" : ""} ${waiting ? "dots" : ""}`}>
        <span className="sr">{t.role === "user" ? "You: " : "Genie: "}</span>
        {t.preview && <Bill preview={t.preview.preview} />}
        {waiting ? <span className="typing" role="status" aria-label="Genie is typing"><i /><i /><i />{!t.place && !!t.tools?.length && <small><Roll value={TOOL_LABELS[t.tools.at(-1)!.name] ?? ""} /></small>}{t.place && <small>{t.place === 1 ? "Many people are asking. You are next." : `Many people are asking. You are number ${t.place} in line.`}</small>}</span> : <m.p initial={fresh && t.role === "assistant" && { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>{t.text}</m.p>}
        {t.order && <OrderCard order={order?.order_id === t.order.order_id ? order : t.order} busy={busy} onSend={onSend} />}
        {t.options && (
          <ol className="options">
            {t.options.map((d, i) => (
              <m.li key={d.id} {...row(i)}>
                <button disabled={!ready} onClick={() => onSend(`option ${i + 1}`)}>
                  <span className="n">{i + 1}</span><b>{d.name}</b><span className="num">{rupees(d.price)}</span>
                  <small>{d.restaurant}, {d.eta} min, rated {d.rating}, spice {d.spice} of 5</small>
                </button>
              </m.li>
            ))}
          </ol>
        )}
        {t.choices && (
          <ul className="options choices">
            {t.choices.map((c, i) => <m.li key={c.label} {...row(i)}><button disabled={!ready} onClick={() => onSend(c.say)}><b>{c.label}</b><small>{c.detail}</small></button></m.li>)}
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
      <AnimatePresence initial={fresh}>
        {ready && (t.preview || (t.role === "assistant" && !t.options && ASKS.test(t.text))) && (
          <m.div className="replies" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
            {t.preview ? <SlideToConfirm label={`Slide ${t.preview.second ? "again" : "to order"}, ${rupees(t.preview.preview.total)}`} busyLabel="Placing your order" onConfirm={() => onSend("yes")} /> : <button onClick={() => onSend("yes")}>Yes</button>}
            <button onClick={() => onSend("no")}>{t.preview ? "Not yet" : "No"}</button>
            {t.preview && !t.preview.second && <><button onClick={() => onSend("Add a note for the chef")}>{t.preview.preview.note_to_chef ? "Change the note" : "Note for the chef"}</button><button onClick={() => onSend("Change the address")}>Change address</button><button onClick={() => onSend("Change the delivery time")}>{t.preview.preview.deliver_at ? "Change the time" : "Send it later"}</button><button onClick={() => onSend(t.preview?.preview.payment === "cash" ? "Pay by UPI" : "Pay by cash")}>{t.preview.preview.payment === "cash" ? "Pay by UPI" : "Pay by cash"}</button><button onClick={() => onSend(t.preview?.preview.discount ? "Remove the offer" : "Show offers")}>{t.preview.preview.discount ? "Remove offer" : "Offers"}</button></>}
          </m.div>
        )}
      </AnimatePresence>
    </m.li>
  );
}
