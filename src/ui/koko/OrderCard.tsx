"use client";

/* Adapted from Kokonut UI (MIT, @dorianbaffier, https://kokonutui.com), see THIRD_PARTY.md. Theirs invents a courier and counts down. Ours shows only what the order says. */
import { useEffect, useLayoutEffect, useRef } from "react";
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import type { Order } from "@/agent/genie";
import { whenLabel } from "@/core/schedule";
import { eaters, planned, STATUSES, rupees, statusLabel } from "../order";
import { Roll } from "./Roll";

const ROUTE = "M28 70 C 72 70, 82 30, 128 30 S 182 72, 226 64 S 270 26, 292 26";
/** How far along the drawn road each step is. It stands for progress, not for a real position. */
const ALONG = [0.12, 0.26, 0.45, 0.74, 1];

/** A live card: the scooter follows the road as the order moves on, and the road turns green on arrival. */
export function OrderCard({ order, busy, onSend }: { order: Order; busy: boolean; onSend: (text: string) => void }) {
  const at = STATUSES.findIndex(([id]) => id === order.status);
  const off = at < 0;
  const arrived = order.status === "DELIVERED";
  const goal = off ? 0 : ALONG[at]!;
  const calm = useReducedMotion();
  const progress = useMotionValue(goal);
  const x = useMotionValue(28);
  const y = useMotionValue(70);
  const road = useRef<SVGPathElement>(null);
  const place = (along: number) => {
    const path = road.current;
    if (!path) return;
    const p = path.getPointAtLength(along * path.getTotalLength());
    x.set(p.x);
    y.set(p.y);
  };
  useMotionValueEvent(progress, "change", place);
  useLayoutEffect(() => place(progress.get()));
  useEffect(() => {
    const go = animate(progress, goal, { duration: calm ? 0 : 1.1, ease: "easeInOut" });
    return () => go.stop();
  }, [goal, calm, progress]);

  return (
    <section className={`ride ${arrived ? "arrived" : ""} ${off ? "off" : ""}`} aria-label="Your order">
      <p className="top"><b>{order.restaurant.name}</b><span className="dot">{off ? "Cancelled" : arrived ? "Delivered" : planned(order) ? "Planned" : "Live"}</span></p>
      <p className="muted to">{off || arrived ? `To ${order.address}` : order.deliver_at ? `To ${order.address}, ${whenLabel(order.deliver_at)}` : `To ${order.address}, about ${order.eta_minutes} min`}</p>
      <div className="now">
        <strong><Roll value={planned(order) ? "Planned" : statusLabel(order.status)} /></strong>
        {!off && <span className="ticks5" aria-hidden>{STATUSES.map(([id], i) => <i key={id} className={i <= at ? "on" : ""} />)}</span>}
      </div>
      {!off && (
        <svg viewBox="0 0 320 96" aria-hidden>
          <g className="streets"><path d="M0 48H320" strokeWidth="6" /><path d="M96 0V96M200 0l50 96" strokeWidth="5" /><path d="M0 14 140 4" strokeWidth="4" /></g>
          <circle className="park" cx="146" cy="80" r="22" />
          <path className="ahead" d={ROUTE} ref={road} />
          <m.path className="behind" d={ROUTE} style={{ pathLength: progress }} />
          <g className="pin" transform="translate(28 70)"><circle r="11" /><path d="M-5-1h10l-1-4h-8zM-4-1v5h8v-5" /></g>
          <g className="pin end" transform="translate(292 26)"><circle r="11" /><path d={arrived ? "m-4.500 0 3 3.500 6-7" : "M-5.500 0 0-5l5.500 5M-4-1v5.500h8V-1"} /></g>
          {!arrived && <m.g style={{ x, y }}><circle className="halo" r="18" /><circle className="rider" r="12" /><g className="scoot" transform="translate(-7.500 -6) scale(.45)"><rect x="2" y="3" width="10" height="8" rx="1.500" /><path d="M3 18c0-3 2-5 5-5h8l2 6h4c0-4 1.500-6 4-7L23.500 4H20" /><circle cx="7.500" cy="20.500" r="3" /><circle cx="27" cy="20.500" r="3" /></g></m.g>}
        </svg>
      )}
      <p className="foot"><span className="num">{rupees(order.total)}</span>, {order.payment === "cash" ? "cash on delivery" : "UPI, demo"}{order.discount > 0 && `, ${rupees(order.discount)} off with ${order.offer_code}`}{order.note_to_chef && <><br />Note for the chef: {order.note_to_chef}</>}{order.for_people.length > 0 && <><br />{eaters(order.for_people)}</>}{order.cancel_reason && <><br /><b>{order.cancel_reason}</b></>}</p>
      <div className="after">
        {arrived && <fieldset><legend>{order.your_rating ? "Your rating" : "How was it?"}</legend>{[1, 2, 3, 4, 5].map((n) => <button key={n} disabled={busy} className={n <= (order.your_rating ?? 0) ? "on" : ""} aria-label={`${n} ${n === 1 ? "star" : "stars"}`} aria-pressed={n === order.your_rating} onClick={() => onSend(`${n} ${n === 1 ? "star" : "stars"} for ${order.order_id}`)}>★</button>)}</fieldset>}
        <button className="btn link" disabled={busy} onClick={() => onSend("Help with my order")}>Get help</button>
      </div>
    </section>
  );
}
