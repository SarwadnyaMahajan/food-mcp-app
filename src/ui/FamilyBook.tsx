"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Person } from "@/core/people";
import { api } from "./api";
import { ALLERGENS, allergenLabel, dietLabel, DIETS } from "./choices";

type Saved = { people: Person[] };

function CardForm({ old, onSaved, onCancel }: { old?: Person; onSaved: (all: Person[]) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      onSaved((await api<Saved>(old ? `/api/people?id=${old.id}` : "/api/people", old ? "PUT" : "POST", { name: form.get("name"), diet: form.get("diet") || null, allergens: form.getAll("allergens") })).people);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <form className="form" onSubmit={submit}>
      <label className="field"><span>Name</span><input name="name" required maxLength={20} pattern="[\p{L} ]*" placeholder="Mom" defaultValue={old?.name} /></label>
      <fieldset>
        <legend>What do they eat?</legend>
        <div className="chips">
          <label><input type="radio" name="diet" value="" defaultChecked={!old?.diet} /><span>Same as me</span></label>
          {DIETS.map(([id, label]) => <label key={id}><input type="radio" name="diet" value={id} defaultChecked={old?.diet === id} /><span>{label}</span></label>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>What must they never eat?</legend>
        <div className="chips">{ALLERGENS.map(([id, label]) => <label key={id}><input type="checkbox" name="allergens" value={id} defaultChecked={old?.allergens.includes(id)} /><span>{label}</span></label>)}</div>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><button className="btn main" disabled={busy}>Save card</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

/** Allergy cards for people someone orders for. */
export function FamilyBook() {
  const [all, setAll] = useState<Person[] | null>(null);
  const [form, setForm] = useState<Person | "new" | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<Saved>("/api/people").then((d) => setAll(d.people), (err: Error) => setError(err.message)); }, []);
  if (form) return <CardForm old={form === "new" ? undefined : form} onCancel={() => setForm(null)} onSaved={(next) => { setAll(next); setForm(null); }} />;
  return (
    <div className="form">
      <p className="muted">Say &quot;a dosa for Mom&quot; and every dish is checked for both of you.</p>
      {!!all?.length && (
        <ul className="lines">
          {all.map((p) => (
            <li key={p.id}>
              <span><b>{p.name}</b><br /><span className="muted">{p.diet ? dietLabel(p.diet) : "Eats what you eat"}{p.allergens.length ? `, never ${p.allergens.map(allergenLabel).join(", ")}` : ""}</span></span>
              <span className="actions">
                <button className="btn" aria-label={`Edit ${p.name}`} onClick={() => setForm(p)}>Edit</button>
                <button className="btn" aria-label={`Delete ${p.name}`} onClick={() => api<Saved>(`/api/people?id=${p.id}`, "DELETE").then((d) => setAll(d.people), (err: Error) => setError(err.message))}>Delete</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" onClick={() => setForm("new")}>Add a person</button>
    </div>
  );
}
