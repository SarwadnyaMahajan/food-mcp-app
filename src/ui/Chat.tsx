"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Cart, ChatEvent, Order, Preview } from "@/agent/genie";
import type { ShownDish } from "@/agent/state";
import { api } from "./api";

type ToolStep = Extract<ChatEvent, { type: "tool" }>;
type Turn = {
  id: string; role: "user" | "assistant"; text: string;
  tools?: ToolStep[]; options?: ShownDish[]; preview?: { preview: Preview; second: boolean }; order?: Order; answeredBy?: string; failed?: boolean;
};
type StreamEvent = ChatEvent | { type: "start"; conversationId: string } | { type: "error"; message: string };

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searched safe dishes", get_menu: "Read the menu", add_to_cart: "Changed the cart", view_cart: "Checked the cart",
  preview_order: "Checked the order", place_order: "Placed the order", track_order: "Checked the order status", cancel_order: "Cancelled the order",
};
const REFUSED: Record<string, string> = { OVER_MAX_TOTAL: "over your limit", RESTAURANT_CONFLICT: "one restaurant per order", NEEDS_RECONFIRMATION: "needs a second yes", CART_CHANGED: "the cart changed", CONFIRMATION_EXPIRED: "the preview expired" };
const STATUSES = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Preparing"], ["OUT_FOR_DELIVERY", "Out for delivery"], ["DELIVERED", "Delivered"]] as const;
const STARTERS = ["Something spicy under ₹300 in 30 minutes", "A light lunch", "Show me biryani for two", "Kuch meetha dikhao"];

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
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

function Tracker({ order: initial }: { order: Order }) {
  const [order, setOrder] = useState(initial);
  useEffect(() => {
    if (initial.status === "DELIVERED" || initial.status === "CANCELLED") return;
    const source = new EventSource(`/api/orders/${initial.order_id}/stream`);
    source.onmessage = (e) => {
      const next = JSON.parse(e.data) as Order;
      setOrder(next);
      if (next.status === "DELIVERED" || next.status === "CANCELLED") source.close();
    };
    return () => source.close();
  }, [initial.order_id, initial.status]);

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

export function Chat({ name }: { name: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const conversation = useRef<string | null>(null);
  const bottom = useRef<HTMLLIElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ conversation_id: string | null; messages: { id: number; role: "user" | "assistant"; text: string }[]; cart: Cart; order: Order | null }>("/api/chat")
      .then((d) => {
        conversation.current = d.conversation_id;
        setTurns(d.messages.map((m) => ({ id: String(m.id), role: m.role, text: m.text })));
        setCart(d.cart);
        setOrder(d.order);
      })
      .catch((err: Error) => setNotice(err.message))
      .finally(() => setBusy(false));
  }, []);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would call it as a cleanup function.
    void bottom.current?.scrollIntoView({ block: "end" });
  }, [turns]);

  const send = useCallback(async (text: string) => {
    const id = crypto.randomUUID();
    setBusy(true);
    setNotice("");
    setTurns((t) => [...t, { id: `${id}-u`, role: "user", text }, { id, role: "assistant", text: "", tools: [] }]);
    const update = (change: (t: Turn) => Turn) => setTurns((all) => all.map((t) => (t.id === id ? change(t) : t)));
    const handle = (e: StreamEvent) => {
      if (e.type === "start") conversation.current = e.conversationId;
      else if (e.type === "text") update((t) => ({ ...t, text: `${t.text} ${e.text}`.trim() }));
      else if (e.type === "tool") update((t) => ({ ...t, tools: [...(t.tools ?? []), e] }));
      else if (e.type === "options") update((t) => ({ ...t, options: e.dishes }));
      else if (e.type === "preview") update((t) => ({ ...t, preview: e }));
      else if (e.type === "cart") setCart(e.cart);
      else if (e.type === "order") setOrder(e.order);
      else if (e.type === "done") update((t) => ({ ...t, answeredBy: e.answeredBy }));
      else update((t) => ({ ...t, text: `${t.text} ${e.message}`.trim(), failed: true }));
    };
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversation_id: conversation.current, text, client_message_id: id }) });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: { message: string } } | null;
        throw new Error(data?.error?.message);
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (rest + value).split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) if (line) handle(JSON.parse(line) as StreamEvent);
      }
    } catch (err) {
      handle({ type: "error", message: (err as Error).message || "I lost the connection. Please check your cart, then try again." });
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void send(text);
  }

  async function setQuantity(dishId: string, quantity: number) {
    setBusy(true);
    try {
      setCart(await api<Cart>("/api/cart", "POST", { dish_id: dishId, quantity }));
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const last = turns.at(-1)?.id;
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;

  return (
    <div className="work">
      <main className="talk">
        <div className="log">
          {turns.length === 0 && !busy ? (
            <div className="starters">
              <h1>What are you craving, {name}?</h1>
              <p className="muted">I only suggest dishes that suit your profile, and I never order until you say yes.</p>
              <div>{STARTERS.map((s) => <button key={s} className="btn" onClick={() => send(s)}>{s}</button>)}</div>
            </div>
          ) : (
            <ol aria-live="polite">
              {turns.map((t) => (
                <li key={t.id} className={`turn ${t.role}`}>
                  {!!t.tools?.length && <Trace tools={t.tools} by={t.answeredBy} />}
                  {t.preview && (
                    <section className="bill" aria-label="Order preview">
                      <h3>{t.preview.preview.restaurant.name}</h3>
                      <table className="rows num"><tbody>
                        {t.preview.preview.items.map((i) => <tr key={i.dish_id}><td>{i.quantity} × {i.name}</td><td>{rupees(i.line_total)}</td></tr>)}
                        <tr className="total"><td>Total</td><td>{rupees(t.preview.preview.total)}</td></tr>
                      </tbody></table>
                      <p className="muted">To {t.preview.preview.address}, in about {t.preview.preview.eta_minutes} minutes</p>
                      {t.id === last && !busy && (
                        <div className="actions">
                          <button className="btn main" onClick={() => send("yes")}>Yes, place it</button>
                          <button className="btn" onClick={() => send("no")}>Not yet</button>
                        </div>
                      )}
                    </section>
                  )}
                  {t.options && (
                    <ol className="options">
                      {t.options.map((d, i) => (
                        <li key={d.id}>
                          <button disabled={busy || t.id !== last} onClick={() => send(`option ${i + 1}`)}>
                            <span className="n">{i + 1}</span><b>{d.name}</b><span className="num">{rupees(d.price)}</span>
                            <small>{d.restaurant}, {d.eta} min, rated {d.rating}, spice {d.spice} of 5</small>
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                  {(t.text || t.role === "assistant") && <p className={`bubble ${t.failed ? "error" : ""} ${!t.text && t.id === last && busy ? "dots" : ""}`}>{t.text}</p>}
                </li>
              ))}
              <li ref={bottom} aria-hidden />
            </ol>
          )}
        </div>
        <div className="say">
          {notice && <p className="error" role="alert">{notice}</p>}
          <form onSubmit={submit}>
            <input ref={input} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} aria-label="Message Genie" placeholder="Try: something spicy under 300, no peanuts" autoComplete="off" />
            <button className="btn main" disabled={busy || !draft.trim()}>Send</button>
          </form>
        </div>
      </main>
      <aside className={`cart ${cartOpen ? "open" : ""}`} aria-label="Cart">
        <button className="cart-toggle" aria-expanded={cartOpen} onClick={() => setCartOpen(!cartOpen)}>
          <span>{order && !count ? `Order: ${order.status.toLowerCase().replaceAll("_", " ")}` : `Cart: ${count} ${count === 1 ? "item" : "items"}`}</span>
          <span className="num">{cartOpen ? "Hide" : rupees(cart?.total ?? 0)}</span>
        </button>
        <div className="cart-body">
          {order && <Tracker key={`${order.order_id}-${order.status}`} order={order} />}
          <section>
            <h2 className="cart-title">Your cart</h2>
            {!cart || cart.empty ? <p className="muted">Nothing here yet. Tell Genie what you feel like eating.</p> : (
              <>
                <p className="muted">{cart.restaurant?.name}, about {cart.eta_minutes} minutes</p>
                <ul className="lines">
                  {cart.items.map((i) => (
                    <li key={i.dish_id}>
                      <span>{i.name}</span><span className="num">{rupees(i.line_total)}</span>
                      <span className="qty">
                        <button aria-label={`One less ${i.name}`} disabled={busy} onClick={() => setQuantity(i.dish_id, i.quantity - 1)}>−</button>
                        <span className="num" aria-label={`Quantity ${i.quantity}`}>{i.quantity}</span>
                        <button aria-label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => setQuantity(i.dish_id, i.quantity + 1)}>+</button>
                      </span>
                      {i.blocked_reasons.map((r) => <span key={r.code} className="error">{r.message}</span>)}
                    </li>
                  ))}
                </ul>
                <p className="sum num"><span>Total</span><span>{rupees(cart.total)}</span></p>
                <button className="btn main" disabled={busy || !cart.can_preview} onClick={() => { setCartOpen(false); void send("checkout"); }}>Check this order</button>
              </>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
