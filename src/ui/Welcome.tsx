"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "./api";
import { ALLERGENS, allergenLabel, CITIES, DIETS, dietLabel } from "./choices";
import { Avatar } from "./icons";

const Said = ({ by, children }: { by: "user" | "assistant"; children: ReactNode }) => <li className={`turn ${by}`}><div className="bubble">{children}</div></li>;
const SAMPLE = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500, address: "MG Road", address_label: "Home" };

/** The first chat with a new person. Genie asks once what is safe and where to deliver, and the profile keeps the answers. */
export function Welcome({ name, next = "/" }: { name: string; next?: string }) {
  const [diet, setDiet] = useState("");
  const [allergies, setAllergies] = useState<string[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [diet, allergies]);

  async function save(profile: object) {
    setBusy(true);
    setError("");
    try {
      // Saving the same profile twice changes nothing.
      await api("/api/profile", "PUT", profile, { retry: true });
      window.location.assign(next);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  function finish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    void save({ ...form, budget: Number(form.budget), diet, allergens: allergies });
  }

  return (
    <main className="talk hello">
      <header className="bar"><Avatar /><div className="who"><b>Genie</b><span>online</span></div><button className="btn link" disabled={busy} onClick={() => save(SAMPLE)}>Skip, use a sample</button></header>
      <div className="log">
        <ol aria-live="polite">
          <Said by="assistant"><p>Hi {name}, I am Genie. Three quick questions, asked only once. What do you eat?</p></Said>
          {!diet ? <li className="replies">{DIETS.map(([id, label]) => <button key={id} onClick={() => setDiet(id)}>{label}</button>)}</li> : (
            <>
              <Said by="user"><p>{dietLabel(diet)}</p></Said>
              <Said by="assistant">
                <p>Any allergies? I will never show or order a dish with them.</p>
                {!allergies && (
                  <div className="chips">
                    {ALLERGENS.map(([id, label]) => (
                      <label key={id}><input type="checkbox" checked={picked.includes(id)} onChange={() => setPicked((p) => (p.includes(id) ? p.filter((a) => a !== id) : [...p, id]))} /><span>{label}</span></label>
                    ))}
                  </div>
                )}
              </Said>
              {!allergies && <li className="replies"><button onClick={() => setAllergies(picked)}>{picked.length ? `Save ${picked.length === 1 ? "this one" : `these ${picked.length}`}` : "No allergies"}</button></li>}
            </>
          )}
          {allergies && (
            <>
              <Said by="user"><p>{allergies.length ? allergies.map(allergenLabel).join(", ") : "No allergies"}</p></Said>
              <Said by="assistant">
                <p>Got it. Where should I deliver? You can add more addresses later, also for other people.</p>
                <form className="form" onSubmit={finish}>
                  <label className="field"><span>Address</span><input name="address" required minLength={3} maxLength={200} autoComplete="street-address" /><small>Never sent to any AI</small></label>
                  <div className="pair">
                    <label className="field"><span>Call it</span><input name="address_label" required maxLength={20} pattern="[\p{L} ]*" defaultValue="Home" /></label>
                    <label className="field"><span>City</span><select name="city" defaultValue="Bengaluru">{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
                  </div>
                  <label className="field"><span>Usual budget (₹)</span><input name="budget" type="number" min={50} max={100000} required defaultValue={500} /></label>
                  <button className="btn main" disabled={busy}>Start ordering</button>
                </form>
              </Said>
            </>
          )}
          <li ref={end} aria-hidden />
        </ol>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </main>
  );
}
