"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SavedAddress } from "@/core/addresses";
import { api } from "./api";
import { CITIES } from "./choices";

type Saved = { addresses: SavedAddress[] };
const MAIN_ID = "main";

function AddressForm({ old, onSaved, onCancel }: { old?: SavedAddress; onSaved: (all: SavedAddress[], label: string) => void; onCancel?: () => void }) {
  const [other, setOther] = useState(!!old?.phone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      const { addresses } = await api<Saved>(old ? `/api/addresses?id=${old.id}` : "/api/addresses", old ? "PUT" : "POST", form);
      onSaved(addresses, form.label!.trim());
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <form className="form" onSubmit={submit}>
      <div className="pair">
        <label className="field"><span>Call it</span><input name="label" required maxLength={20} pattern="[\p{L} ]*" placeholder="Office" defaultValue={old?.label} /></label>
        <label className="field"><span>City</span><select name="city" defaultValue={old?.city ?? "Bengaluru"}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      <label className="field"><span>Address</span><input name="address" required minLength={3} maxLength={200} autoComplete="street-address" defaultValue={old?.address} /><small>Never sent to any AI</small></label>
      <div className="chips"><label><input type="checkbox" checked={other} onChange={(e) => setOther(e.target.checked)} /><span>Someone else receives it</span></label></div>
      {other && (
        <div className="pair">
          <label className="field"><span>Their name</span><input name="recipient" required maxLength={60} defaultValue={old?.recipient} /></label>
          <label className="field"><span>Their phone</span><input name="phone" type="tel" required maxLength={16} placeholder="98765 43210" defaultValue={old?.phone} /></label>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn main" disabled={busy}>Save address</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

/** Every saved address, with add, change and delete. With `onUse` it also picks one for this order. */
export function AddressBook({ onUse, adding = false }: { onUse?: (label: string) => void; adding?: boolean }) {
  const [all, setAll] = useState<SavedAddress[] | null>(null);
  const [form, setForm] = useState<SavedAddress | "new" | null>(adding ? "new" : null);
  const [error, setError] = useState("");
  useEffect(() => { api<Saved>("/api/addresses").then((d) => setAll(d.addresses), (err: Error) => setError(err.message)); }, []);
  const remove = (id: string) => api<Saved>(`/api/addresses?id=${id}`, "DELETE").then((d) => setAll(d.addresses), (err: Error) => setError(err.message));

  if (form) {
    return <AddressForm old={form === "new" ? undefined : form} onCancel={() => setForm(null)} onSaved={(next, label) => {
      setAll(next);
      setForm(null);
      if (form === "new") onUse?.(label);
    }} />;
  }
  return (
    <div className="form">
      <ul className="lines">
        {all?.map((a) => (
          <li key={a.id}>
            <span><b>{a.label}</b><br /><span className="muted">{a.address}, {a.city}{a.phone && <><br />For {a.recipient}, <span className="num">{a.phone}</span></>}</span></span>
            <span className="actions">
              {onUse && <button className="btn main" onClick={() => onUse(a.label)}>Deliver here</button>}
              {a.id === MAIN_ID ? !onUse && <span className="muted">Set in your profile</span> : (
                <>
                  <button className="btn" aria-label={`Edit ${a.label}`} onClick={() => setForm(a)}>Edit</button>
                  <button className="btn" aria-label={`Delete ${a.label}`} onClick={() => remove(a.id)}>Delete</button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" onClick={() => setForm("new")}>Add a new address</button>
    </div>
  );
}

/** The address book over the chat. Mounted only while it is open, so it always shows the newest list. */
export function AddressDialog({ adding, onUse, onClose }: { adding: boolean; onUse: (label: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} className="film sheet" aria-label="Your addresses" onClose={onClose}>
      <header><h2>Where should it go?</h2><button className="btn" onClick={() => box.current?.close()}>Close</button></header>
      <AddressBook adding={adding} onUse={(label) => { box.current?.close(); onUse(label); }} />
    </dialog>
  );
}
