"use client";

import type { FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import type { Cart, Order } from "@/agent/genie";
import { GroupBox, type Group } from "./GroupBox";
import { BackIcon, ScooterIcon } from "./icons";
import { rupees } from "./Message";

export const STATUSES = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Preparing"], ["OUT_FOR_DELIVERY", "Out for delivery"], ["DELIVERED", "Delivered"]] as const;
export const statusLabel = (status: Order["status"]) => STATUSES.find(([id]) => id === status)?.[1] ?? "Cancelled";

function Tracker({ order }: { order: Order }) {
  const at = STATUSES.findIndex(([id]) => id === order.status);
  return (
    <section aria-live="polite">
      <h2>{order.status === "CANCELLED" ? "Order cancelled" : order.status === "DELIVERED" ? "Delivered" : "On its way"}</h2>
      <p className="muted">{order.restaurant.name}, <span className="num">{rupees(order.total)}</span></p>
      <p className="muted">To {order.address}{order.note_to_chef && <><br />Note for the chef: {order.note_to_chef}</>}</p>
      {order.status !== "CANCELLED" && (
        <div className="road" aria-hidden>
          <m.span className="done" initial={false} animate={{ scaleX: at / (STATUSES.length - 1) }} transition={{ duration: 1.1, ease: "easeInOut" }} />
          <m.span className="lane" initial={false} animate={{ x: `${(at / (STATUSES.length - 1)) * 100}%` }} transition={{ duration: 1.1, ease: "easeInOut" }}><ScooterIcon /></m.span>
        </div>
      )}
      {order.status !== "CANCELLED" && <ol className="steps">{STATUSES.map(([id, label], i) => <li key={id} className={`${i <= at ? "done" : ""} ${i === at ? "now" : ""}`}>{label}</li>)}</ol>}
      <p className="muted">This is a demo, so orders move faster than real life.</p>
    </section>
  );
}

/** Where this cart goes and what the kitchen should know. Both travel through the chat, like everything else. */
function Delivery({ cart, busy, onAddress, onNote }: { cart: Cart; busy: boolean; onAddress: () => void; onNote: (note: string) => void }) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get("note")).trim();
    if (note !== cart.note_to_chef) onNote(note);
  }
  return (
    <div className="delivery">
      <p><span className="muted">Deliver to</span><br /><b>{cart.deliver_to}</b></p>
      <button className="btn" disabled={busy} onClick={onAddress}>Change</button>
      <form onSubmit={submit}>
        <label className="field"><span>Note for the chef</span><input key={cart.note_to_chef} name="note" maxLength={140} placeholder="Less oil, no onion" defaultValue={cart.note_to_chef} /></label>
        <button className="btn" disabled={busy}>Save</button>
      </form>
    </div>
  );
}

type Props = {
  chat: string | null; cart: Cart | null; order: Order | null; group: Group | null; busy: boolean;
  onClose: () => void; onQuantity: (dishId: string, quantity: number) => void; onCheck: () => void; onGroup: (g: Group | null) => void; onAddress: () => void; onNote: (note: string) => void;
};

export function CartPanel({ chat, cart, order, group, busy, onClose, onQuantity, onCheck, onGroup, onAddress, onNote }: Props) {
  return (
    <aside className="cart" aria-label="Cart">
      <header className="bar"><button className="icon close" aria-label="Back to the chat" onClick={onClose}><BackIcon /></button><h2>Your cart</h2></header>
      <div className="cart-body">
        {order && <Tracker order={order} />}
        <section>
          {!cart || cart.empty ? <p className="muted">Your cart is empty. Tell Genie what you feel like eating.</p> : (
            <>
              <h3>{cart.restaurant?.name}</h3>
              <p className="muted">About {cart.eta_minutes} minutes</p>
              <ul className="lines">
                <AnimatePresence initial={false}>
                  {cart.items.map((i) => (
                    <m.li key={i.dish_id} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16, transition: { duration: 0.14 } }}>
                      <span>{i.name}</span><span className="num">{rupees(i.line_total)}</span>
                      <span className="qty">
                        <button aria-label={`One less ${i.name}`} disabled={busy} onClick={() => onQuantity(i.dish_id, i.quantity - 1)}>−</button>
                        <m.span key={i.quantity} className="num" initial={{ scale: 1.35 }} animate={{ scale: 1 }} aria-label={`Quantity ${i.quantity}`}>{i.quantity}</m.span>
                        <button aria-label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => onQuantity(i.dish_id, i.quantity + 1)}>+</button>
                      </span>
                      {i.blocked_reasons.map((r) => <span key={r.code} className="error">{r.message}</span>)}
                    </m.li>
                  ))}
                </AnimatePresence>
              </ul>
              <Delivery cart={cart} busy={busy} onAddress={onAddress} onNote={onNote} />
              <p className="sum num"><span>Total</span><m.span key={cart.total} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>{rupees(cart.total)}</m.span></p>
              <button className="btn main" disabled={busy || !cart.can_preview} onClick={onCheck}>Check this order</button>
            </>
          )}
        </section>
        <GroupBox key={chat} chat={chat} group={group} names={new Map(cart?.items.map((i) => [i.dish_id, i.name]))} onChange={onGroup} />
      </div>
    </aside>
  );
}
