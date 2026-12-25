"use client";

import type { Cart, Order } from "@/agent/genie";
import { GroupBox, type Group } from "./GroupBox";
import { BackIcon } from "./icons";
import { rupees } from "./Message";

export const STATUSES = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Preparing"], ["OUT_FOR_DELIVERY", "Out for delivery"], ["DELIVERED", "Delivered"]] as const;
export const statusLabel = (status: Order["status"]) => STATUSES.find(([id]) => id === status)?.[1] ?? "Cancelled";

function Tracker({ order }: { order: Order }) {
  const at = STATUSES.findIndex(([id]) => id === order.status);
  return (
    <section aria-live="polite">
      <h2>{order.status === "CANCELLED" ? "Order cancelled" : order.status === "DELIVERED" ? "Delivered" : "On its way"}</h2>
      <p className="muted">{order.restaurant.name}, <span className="num">{rupees(order.total)}</span></p>
      {order.status !== "CANCELLED" && <ol className="steps">{STATUSES.map(([id, label], i) => <li key={id} className={`${i <= at ? "done" : ""} ${i === at ? "now" : ""}`}>{label}</li>)}</ol>}
      <p className="muted">This is a demo, so orders move faster than real life.</p>
    </section>
  );
}

type Props = {
  cart: Cart | null; order: Order | null; group: Group | null; busy: boolean;
  onClose: () => void; onQuantity: (dishId: string, quantity: number) => void; onCheck: () => void; onGroup: (g: Group | null) => void;
};

export function CartPanel({ cart, order, group, busy, onClose, onQuantity, onCheck, onGroup }: Props) {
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
                {cart.items.map((i) => (
                  <li key={i.dish_id}>
                    <span>{i.name}</span><span className="num">{rupees(i.line_total)}</span>
                    <span className="qty">
                      <button aria-label={`One less ${i.name}`} disabled={busy} onClick={() => onQuantity(i.dish_id, i.quantity - 1)}>−</button>
                      <span className="num" aria-label={`Quantity ${i.quantity}`}>{i.quantity}</span>
                      <button aria-label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => onQuantity(i.dish_id, i.quantity + 1)}>+</button>
                    </span>
                    {i.blocked_reasons.map((r) => <span key={r.code} className="error">{r.message}</span>)}
                  </li>
                ))}
              </ul>
              <p className="sum num"><span>Total</span><span>{rupees(cart.total)}</span></p>
              <button className="btn main" disabled={busy || !cart.can_preview} onClick={onCheck}>Check this order</button>
            </>
          )}
        </section>
        <GroupBox group={group} names={new Map(cart?.items.map((i) => [i.dish_id, i.name]))} onChange={onGroup} />
      </div>
    </aside>
  );
}
