"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import type { Cart, ChatEvent, Order } from "@/agent/genie";
import { AddressDialog } from "./AddressBook";
import { api } from "./api";
import { CartPanel } from "./CartPanel";
import { allergenLabel, dietLabel } from "./choices";
import { ChatList, type ChatSummary } from "./ChatList";
import type { Group } from "./GroupBox";
import { FullScreen } from "./FullScreen";
import { Avatar, BackIcon, BagIcon, BinIcon, HelpIcon, MicIcon, SendIcon } from "./icons";
import { Wave } from "./koko/Wave";
import { isNew, Message, type Turn } from "./Message";
import { newsFrom, orderLabel, rupees, statusLabel } from "./order";
import { dayLabel } from "./time";
import { createSpeaker, useMic, type Speaker } from "./voice";

type StreamEvent = ChatEvent | { type: "start"; conversationId: string } | { type: "error"; message: string };
type Saved = { conversation_id: string | null; messages: { id: number; role: "user" | "assistant" | "care"; text: string; at: string }[]; cart: Cart | null; group: Group | null; order: Order | null; waiting_for_care: boolean; voice: boolean };
type Care = { answers: { id: number; text: string; at: string }[]; waiting: boolean };
type Ideas = { meal: string; usual: { restaurant: string; items: string[] } | null; dishes: { name: string; price: number; eta_minutes: number }[] };

const STARTERS = ["Something spicy under ₹300 in 30 minutes", "Kuch meetha dikhao", "मुझे पनीर चाहिए"];
/** Loaded only when someone is about to order. */
const party = () => import("./celebrate").catch(() => null);
const finished = (o: Order) => o.status === "DELIVERED" || o.status === "CANCELLED";

export type ChatProps = { name: string; diet: string; allergens: string[] };

export function Chat({ name, diet, allergens }: ChatProps) {
  const [avoid, setAvoid] = useState(allergens);
  /** The address book is open, to look or to add one. */
  const [book, setBook] = useState<"look" | "add" | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  /** What a narrow screen shows. Wide screens show everything. */
  const [view, setView] = useState<"chat" | "list" | "cart">("chat");
  const [group, setGroup] = useState<Group | null>(null);
  /** A help ticket from this chat is open, so a person may answer here. */
  const [waiting, setWaiting] = useState(false);
  const [voice, setVoice] = useState(false);
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  const [seconds, setSeconds] = useState(0);
  const speaker = useRef<Speaker | null>(null);
  const busyNow = useRef(false);
  const conversation = useRef<string | null>(null);
  const status = useRef<Order["status"] | null>(null);
  const bottom = useRef<HTMLLIElement>(null);
  /** A phone keyboard, a turned phone or full screen changes the room for the chat. Whoever was reading the end stays there. */
  const log = useCallback((box: HTMLDivElement | null) => {
    if (!box) return;
    let atEnd = true;
    const look = () => { atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80; };
    const watch = new ResizeObserver(() => { if (atEnd) box.scrollTop = box.scrollHeight; });
    box.addEventListener("scroll", look, { passive: true });
    watch.observe(box);
    return () => { box.removeEventListener("scroll", look); watch.disconnect(); };
  }, []);
  const input = useRef<HTMLInputElement>(null);

  const refreshList = useCallback(() => void api<{ chats: ChatSummary[] }>("/api/chats").then((d) => setChats(d.chats), () => {}), []);
  const load = useCallback((id?: string) =>
    api<Saved>(id ? `/api/chat?id=${id}` : "/api/chat")
      .then((d) => {
        conversation.current = d.conversation_id;
        setCurrent(d.conversation_id);
        setTurns(d.messages.map((m) => ({ id: String(m.id), role: m.role, text: m.text, at: m.at })));
        setCart(d.cart);
        setOrder(d.order);
        setGroup(d.group);
        setWaiting(d.waiting_for_care);
        setVoice(d.voice && !!navigator.mediaDevices && typeof MediaRecorder !== "undefined");
      })
      .catch((err: Error) => setNotice(err.message))
      .finally(() => setBusy(false)), []);
  useEffect(() => {
    void load();
    refreshList();
  }, [load, refreshList]);
  useEffect(() => {
    const newest = bottom.current?.previousElementSibling as HTMLElement | null | undefined;
    const room = newest?.closest(".log")?.clientHeight ?? 0;
    // A message taller than the screen, such as a full menu, is read from its top.
    // New messages glide in. An opened chat starts at its end, with nothing to watch.
    const behavior = isNew(turns.at(-1)) && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant";
    // Braces matter: newer browsers return a promise here, and React would call it as a cleanup function.
    void (newest && newest.offsetHeight > room ? newest.scrollIntoView({ block: "start", behavior }) : bottom.current?.scrollIntoView({ block: "end", behavior }));
  }, [turns, busy]);

  useEffect(() => { busyNow.current = busy; }, [busy]);
  const empty = turns.length === 0;
  useEffect(() => {
    // Only a bonus, so if it fails the page simply shows the fixed examples.
    if (empty) api<Ideas>("/api/suggestions").then(setIdeas, () => {});
  }, [empty]);

  const code = group?.code;
  useEffect(() => {
    if (!code || !current) return;
    // Friends can change this cart at any time while a group order is open.
    const timer = setInterval(() => {
      if (document.hidden || busyNow.current) return;
      api<{ cart: Cart; group: Group | null }>(`/api/cart?chat=${current}`).then((d) => {
        // The person may have opened another chat meanwhile, and that one has its own cart.
        if (busyNow.current || conversation.current !== current) return;
        setCart(d.cart);
        setGroup(d.group);
      }, () => {});
    }, 6_000);
    return () => clearInterval(timer);
  }, [code, current]);

  useEffect(() => {
    if (!waiting || !current) return;
    const ask = () => {
      if (document.hidden || busyNow.current) return;
      api<Care>(`/api/care?chat=${current}`).then((d) => {
        if (conversation.current !== current) return;
        setTurns((all) => {
          const seen = new Set(all.map((t) => t.id.replace(/^care-/, "")));
          const fresh = d.answers.filter((a) => !seen.has(String(a.id)));
          return fresh.length ? [...all, ...fresh.map((a) => ({ id: `care-${a.id}`, role: "care" as const, text: a.text, at: a.at }))] : all;
        });
        if (!d.waiting) setWaiting(false);
      }, () => {});
    };
    const timer = setInterval(ask, 15_000);
    document.addEventListener("visibilitychange", ask);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", ask); };
  }, [waiting, current]);

  const orderId = order && !finished(order) ? order.order_id : null;
  const from = order ? newsFrom(order) : 0;
  useEffect(() => { status.current = order?.status ?? null; }, [order]);
  useEffect(() => {
    if (!orderId) return;
    let source: EventSource | undefined;
    const listen = () => {
      source = new EventSource(`/api/orders/${orderId}/stream`);
      source.onmessage = (e) => {
        const next = JSON.parse(e.data) as Order;
        if (status.current && next.status !== status.current) {
          // News about the order arrives in the chat, like a message.
          setTurns((t) => (t.length ? [...t, { id: `${next.order_id}-${next.status}`, role: "note", at: Date.now(), text: `${next.restaurant.name}: ${statusLabel(next.status).toLowerCase()}` }] : t));
        }
        status.current = next.status;
        setOrder(next);
      };
    };
    // An order for tonight has no news before tonight.
    const timer = setTimeout(listen, Math.max(0, from - Date.now()));
    return () => { clearTimeout(timer); source?.close(); };
  }, [orderId, from]);

  const send = useCallback(async (text: string, spoken = false) => {
    const id = crypto.randomUUID();
    let reply = "";
    let repeated = false;
    let placed = false;
    speaker.current?.quiet();
    setBusy(true);
    setNotice("");
    setView("chat");
    const at = Date.now();
    setTurns((t) => [...t, { id: `${id}-u`, role: "user", text, at, spoken, state: "sending" }, { id, role: "assistant", text: "", at, tools: [] }]);
    const mark = (state: Turn["state"]) => setTurns((all) => all.map((t) => (t.id === `${id}-u` ? { ...t, state } : t)));
    const update = (change: (t: Turn) => Turn) => setTurns((all) => all.map((t) => (t.id === id ? change(t) : t)));
    const handle = (e: StreamEvent) => {
      if (e.type === "start") {
        conversation.current = e.conversationId;
        setCurrent(e.conversationId);
        mark("sent");
      } else if (e.type === "text") {
        if (!reply) mark("read");
        reply = `${reply} ${e.text}`.trim();
        update((t) => ({ ...t, at: t.text ? t.at : Date.now(), text: `${t.text} ${e.text}`.trim() }));
      }
      else if (e.type === "tool") {
        placed ||= e.name === "place_order" && e.ok;
        update((t) => ({ ...t, tools: [...(t.tools ?? []), e] }));
      }
      else if (e.type === "options") update((t) => ({ ...t, options: e.dishes }));
      else if (e.type === "choices") update((t) => ({ ...t, choices: e.choices }));
      else if (e.type === "waiting") update((t) => ({ ...t, place: e.place }));
      else if (e.type === "preview") {
        update((t) => ({ ...t, preview: e }));
        void party(); // so it is ready when the order is placed
      }
      else if (e.type === "allergies") setAvoid(e.allergens);
      else if (e.type === "care") setWaiting(true);
      else if (e.type === "cart") setCart(e.cart);
      else if (e.type === "order") {
        status.current = e.order.status;
        setOrder(e.order);
        update((t) => ({ ...t, order: e.order }));
      }
      else if (e.type === "done" && e.answeredBy === "duplicate") repeated = true;
      else if (e.type === "done") update((t) => ({ ...t, answeredBy: e.answeredBy }));
      else update((t) => ({ ...t, text: `${t.text} ${e.message}`.trim(), failed: true }));
    };
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversation_id: conversation.current, text, client_message_id: id, spoken }), signal: AbortSignal.timeout(100_000) });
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
      // A weak network made the browser send this twice. The first one was answered, so show that answer.
      if (repeated && conversation.current) await load(conversation.current);
      // The message is complete by now, so the tick lands on its corner.
      if (placed) void party().then((p) => setTimeout(() => p?.celebrate(bottom.current?.previousElementSibling?.querySelector(".bubble")), 120));
      // A spoken question gets a spoken answer.
      if (spoken && reply && conversation.current) void speaker.current?.say(conversation.current, reply);
    } catch (err) {
      handle({ type: "error", message: (err instanceof DOMException ? "" : (err as Error).message) || "I lost the connection. Please check your cart, then try again." });
    } finally {
      setBusy(false);
      refreshList();
      input.current?.focus();
    }
  }, [refreshList, load]);

  /** Adding an address needs a form, so that one tap opens it instead of sending a message. */
  const tap = useCallback((text: string) => { if (text === "Add a new address") setBook("add"); else void send(text); }, [send]);

  const mic = useMic(useCallback((text) => void send(text, true), [send]), setNotice);
  const recording = mic.state === "recording";
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1_000)), 250);
    return () => { clearInterval(timer); setSeconds(0); };
  }, [recording]);
  function talk() {
    if (recording) return mic.stop();
    speaker.current ??= createSpeaker();
    speaker.current.quiet();
    speaker.current.unlock();
    setNotice("");
    void mic.start();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void send(text);
  }

  function open(id: string) {
    setView("chat");
    if (id === conversation.current) return;
    speaker.current?.quiet();
    setBusy(true);
    setNotice("");
    void load(id);
  }
  function startNew() {
    speaker.current?.quiet();
    conversation.current = null;
    setCurrent(null);
    setTurns([]);
    // A new chat starts a new order. The old chat keeps its cart, and an order on its way stays in view.
    setCart(null);
    setGroup(null);
    setWaiting(false);
    setNotice("");
    setView("chat");
    input.current?.focus();
  }

  async function setQuantity(dishId: string, quantity: number) {
    setBusy(true);
    try {
      setCart(await api<Cart>("/api/cart", "POST", { chat: conversation.current, dish_id: dishId, quantity }, { retry: true }));
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const last = turns.findLast((t) => t.role !== "note" && t.role !== "care")?.id;
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const thinking = busy && turns.at(-1)?.role === "assistant" && !turns.at(-1)?.text;

  return (
    <div className="app" data-view={view} onKeyDown={(e) => { if (e.key === "Escape") { if (recording) mic.cancel(); else setView("chat"); } }}>
      <ChatList chats={chats} current={current} busy={busy} onOpen={open} onNew={startNew} />
      <main className="talk">
        <header className="bar">
          <button className="icon back" aria-label="All chats" onClick={() => setView("list")}><BackIcon /></button>
          <Avatar />
          <div className="who"><b>Genie</b><span>{thinking ? "typing…" : recording ? "listening…" : "online"}</span></div>
          <button className="icon" aria-label="Get help with an order" title="Get help" disabled={busy} onClick={() => void send("Help with my order")}><HelpIcon /></button>
          <FullScreen />
          <button className="icon bag" aria-label={`Open the cart, ${count} ${count === 1 ? "item" : "items"}, ${rupees(cart?.total ?? 0)}`} onClick={() => setView("cart")}>
            <BagIcon />{count > 0 && <m.span key={count} className="count num" initial={{ scale: 1.5 }} animate={{ scale: 1 }}>{count}</m.span>}
          </button>
        </header>
        <AnimatePresence initial={false}>
          {order && !finished(order) && (
            <m.button key="pinned" className="pinned" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.15 } }} onClick={() => setView("cart")}><b>{orderLabel(order)}</b><span>{order.restaurant.name}, <span className="num">{rupees(order.total)}</span></span></m.button>
          )}
        </AnimatePresence>
        <div className="log" ref={log}>
          <p className="rule"><b>{dietLabel(diet)}</b>{avoid.length ? <>, never with <b>{avoid.map(allergenLabel).join(", ")}</b></> : ", no allergies saved"}. <Link href="/profile">Change</Link><br />Genie never orders until you say yes.</p>
          {empty && !busy ? (
            <m.div className="starters" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <div className="bubble"><h1>What are you craving, {name}?</h1><p>Type it, say it, or tap an idea.</p></div>
              {ideas?.usual && (
                <button className="btn main usual" onClick={() => send("my usual")}>Your usual from {ideas.usual.restaurant}?<small>{ideas.usual.items.join(", ")}</small></button>
              )}
              {!!ideas?.dishes.length && (
                <>
                  <h2>Good for {ideas.meal}</h2>
                  <div>{ideas.dishes.map((d, i) => <m.button key={d.name} className="btn" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.05 }} onClick={() => send(d.name)}>{d.name} <span className="muted num">{rupees(d.price)}, {d.eta_minutes} min</span></m.button>)}</div>
                  <h2>Or just say it</h2>
                </>
              )}
              <div>{STARTERS.map((s) => <button key={s} className="btn" onClick={() => send(s)}>{s}</button>)}</div>
            </m.div>
          ) : (
            <ol aria-live="polite">
              {turns.map((t, i) => (
                <Fragment key={t.id}>
                  {(i === 0 || dayLabel(turns[i - 1]!.at) !== dayLabel(t.at)) && <li className="day"><span>{dayLabel(t.at)}</span></li>}
                  <Message turn={t} order={order} live={t.id === last} busy={busy} onSend={tap} />
                </Fragment>
              ))}
              <li ref={bottom} aria-hidden />
            </ol>
          )}
        </div>
        <div className="say">
          {notice && <p className="error" role="alert">{notice}</p>}
          <form onSubmit={submit}>
            {recording ? (
              <>
                <button type="button" className="icon" aria-label="Delete the recording" onClick={mic.cancel}><BinIcon /></button>
                <p className="taping" role="status"><i /><span className="num">0:{String(seconds).padStart(2, "0")}</span><span className="sr">Listening</span><Wave stream={mic.stream} /></p>
              </>
            ) : (
              <input ref={input} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} disabled={mic.state === "reading"} aria-label="Message Genie" placeholder={mic.state === "reading" ? "Reading what you said" : "Type a message"} autoComplete="off" enterKeyHint="send" />
            )}
            {voice && !draft.trim() ? (
              <button type="button" className={`btn round mic ${mic.state}`} disabled={(busy && mic.state === "idle") || mic.state === "reading"} onClick={talk} aria-label={recording ? "Stop and send" : "Speak to Genie"}>{recording ? <SendIcon /> : <MicIcon />}</button>
            ) : (
              <button className="btn main round" disabled={busy || !draft.trim()} aria-label="Send"><SendIcon /></button>
            )}
          </form>
          {recording && <p className="muted mic-note">ElevenLabs turns your voice into text, and we do not keep the recording.</p>}
        </div>
      </main>
      <CartPanel chat={current} cart={cart} order={order} group={group} busy={busy} onClose={() => setView("chat")} onQuantity={setQuantity} onCheck={() => void send("checkout")} onGroup={setGroup} onAddress={() => setBook("look")} onNote={(note) => void send(note ? `Note for the chef: ${note}` : "Remove the note")} onSend={(text) => { setView("chat"); void send(text); }} />
      {book && <AddressDialog adding={book === "add"} onClose={() => setBook(null)} onUse={(label) => void send(`Deliver to ${label}`)} />}
    </div>
  );
}
