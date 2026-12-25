"use client";

import { useCallback, useEffect, useState } from "react";
import type { viewGroup } from "@/core/groups";
import { api } from "./api";

type View = Awaited<ReturnType<typeof viewGroup>>;
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** What a friend sees after opening a group link. */
export function GroupOrder({ code }: { code: string }) {
  const [view, setView] = useState<View | null>(null);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<View>(`/api/group/${code}`).then((v) => { setView(v); setProblem(""); }, (err: Error) => setProblem(err.message)), [code]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 6_000);
    return () => clearInterval(timer);
  }, [load]);

  async function add(id: string, name: string) {
    setBusy(true);
    setNote("");
    try {
      const next = await api<View>(`/api/group/${code}`, "POST", { dish_id: id, quantity: 1, tap_id: crypto.randomUUID() }, { retry: true });
      setView(next);
      setNote(next.added.some((a) => a.dish_id === id) ? `Added ${name}.` : `I am not sure ${name} was added. Please check the list above.`);
    } catch (err) {
      setNote((err as Error).message);
    }
    setBusy(false);
  }

  if (problem) return <p className="error" role="alert">{problem}</p>;
  if (!view) return <p className="muted">Opening the group order</p>;
  if (view.mine) return <p>This is your own group order. Share the link with friends, and place the order from your chat.</p>;
  const names = new Map(view.items.map((i) => [i.dish_id, i.name]));
  return (
    <>
      <h1>{view.host}&apos;s group order</h1>
      {!view.restaurant ? <p>{view.host} has not picked a restaurant yet. This page updates by itself.</p> : (
        <>
          <section className="bill" aria-label="Shared cart">
            <h3>{view.restaurant.name}</h3>
            <table className="rows num"><tbody>
              {view.items.map((i) => <tr key={i.dish_id}><td>{i.quantity} × {i.name}</td><td>{rupees(i.line_total)}</td></tr>)}
              <tr className="total"><td>Total</td><td>{rupees(view.total)}</td></tr>
            </tbody></table>
            {view.added.length > 0 && <ul className="added">{view.added.map((a, i) => <li key={i}><b>{a.by}</b> added {a.quantity} × {names.get(a.dish_id) ?? "a dish that was removed"}</li>)}</ul>}
          </section>
          <h2>Add something</h2>
          <p className="muted" role="status">{note || `These suit both of you. ${view.host} places and pays for the order.`}</p>
          <ul className="options">
            {view.menu.map((d) => (
              <li key={d.id}>
                <button disabled={busy} onClick={() => add(d.id, d.name)}>
                  <span className="n">+</span><b>{d.name}</b><span className="num">{rupees(d.price)}</span>
                  <small>rated {d.rating}, spice {d.spice} of 5</small>
                </button>
              </li>
            ))}
          </ul>
          {view.menu.length === 0 && <p>Nothing on this menu suits both of you. Ask {view.host} to pick another restaurant.</p>}
        </>
      )}
    </>
  );
}
