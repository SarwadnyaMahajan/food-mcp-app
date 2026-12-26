"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { DeskTicket } from "@/core/support";
import { api } from "./api";
import { rupees } from "./order";
import { clockTime, dayLabel } from "./time";

type Ticket = Omit<DeskTicket, "at" | "placedAt"> & { at: string; placedAt: string | null };
type Tickets = { tickets: Ticket[] };
const TOPIC: Record<DeskTicket["topic"], string> = { missing_item: "Missing dish", wrong_item: "Wrong dish", late: "Late order", quality: "Bad food", allergy: "Allergy", payment: "Payment", other: "Something else" };
const READY: Partial<Record<DeskTicket["topic"], string>> = {
  missing_item: "Sorry about the missing dish. We have told the restaurant.", wrong_item: "Sorry, that was the wrong dish. We have told the restaurant.", late: "Sorry for the wait. We are looking into why your order was late.",
  quality: "Sorry the food was not good. We have passed this on to the restaurant.", allergy: "Please do not eat any more of it. How are you feeling now? If you are unwell, call 112.", payment: "No money moves in this demo, so you were not charged.",
};

function Card({ ticket: t, onAnswered }: { ticket: Ticket; onAnswered: (all: Ticket[]) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onAnswered((await api<Tickets>("/api/desk", "PUT", { id: t.id, reply: text })).tickets);
      setText("");
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }
  const ready = READY[t.topic];
  return (
    <li className="ticket">
      <h2>{TOPIC[t.topic]}{t.topic === "allergy" && t.status === "open" && <span className="error"> Answer first</span>}</h2>
      <p className="muted num">{t.id}, {dayLabel(t.at)} {clockTime(t.at)}</p>
      {t.message && <blockquote>{t.message}</blockquote>}
      {t.orderId && <p className="muted">{t.restaurant}: {t.items.join(", ")}. <span className="num">{rupees(t.total ?? 0)}</span>, ordered {t.placedAt && clockTime(t.placedAt)}</p>}
      {t.reply && <p><b>Your answer:</b> {t.reply}</p>}
      {t.status === "open" && (
        <form className="form" onSubmit={submit}>
          <label className="field"><span>Answer, shown in the customer&apos;s chat</span><textarea value={text} onChange={(e) => setText(e.target.value)} required maxLength={500} rows={3} /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions"><button className="btn main" disabled={busy || !text.trim()}>Send answer</button>{ready && !text && <button type="button" className="btn" onClick={() => setText(ready)}>Use a ready answer</button>}</div>
        </form>
      )}
    </li>
  );
}

/** Where a person answers help tickets. Names, addresses and phone numbers never reach this page. */
export function CareDesk() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => fetch("/api/desk", { cache: "no-store" }).then(async (r) => {
    if (r.status === 401) return setLocked(true);
    if (!r.ok) throw new Error();
    setLocked(false);
    setTickets(((await r.json()) as Tickets).tickets);
  }).catch(() => setError("The tickets did not load. Check your connection.")), []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => clearInterval(timer);
  }, [load]);
  async function unlock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    try {
      await api("/api/desk", "POST", { key: new FormData(e.currentTarget).get("key") });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  if (locked) {
    return (
      <form className="form" onSubmit={unlock}>
        <h1>Care desk</h1>
        <label className="field"><span>Desk key</span><input name="key" type="password" autoComplete="current-password" required maxLength={200} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn main">Open</button>
      </form>
    );
  }
  const open = tickets?.filter((t) => t.status === "open").length ?? 0;
  return (
    <section className="form" aria-label="Help tickets">
      <h1>Care desk</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {tickets && <p role="status">{open ? `${open} ${open === 1 ? "customer is" : "customers are"} waiting.` : "Nobody is waiting."}</p>}
      <ol className="tickets">{tickets?.map((t) => <Card key={t.id} ticket={t} onAnswered={setTickets} />)}</ol>
    </section>
  );
}
