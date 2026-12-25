"use client";

import { useState, type FormEvent } from "react";
import { api } from "./api";

export type SavedProfile = { diet: string; allergens: string[]; city: string; budget: number; address: string; address_label: string };

const DIETS = [["veg", "Veg"], ["jain", "Jain"], ["eggetarian", "Eggetarian"], ["nonveg", "Non-veg"]] as const;
const ALLERGENS = [["dairy", "Dairy"], ["gluten", "Gluten"], ["soy", "Soy"], ["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["egg", "Egg"], ["shellfish", "Shellfish"], ["fish", "Fish"]] as const;
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export function ProfileForm({ saved, next = "/" }: { saved: SavedProfile | null; next?: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState<{ lat: number; lng: number } | null>(null);
  const [placeNote, setPlaceNote] = useState("");
  const known = new Set<string>(ALLERGENS.map(([id]) => id));
  const other = saved?.allergens.filter((a) => !known.has(a)).join(", ") ?? "";

  function locate() {
    if (!navigator.geolocation) return setPlaceNote("This browser cannot share a location. We will use the city centre.");
    setPlaceNote("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (p) => { setPlace({ lat: p.coords.latitude, lng: p.coords.longitude }); setPlaceNote("Location added. Delivery times will use it."); },
      () => setPlaceNote("We could not get your location. We will use the city centre."),
      { timeout: 10_000 },
    );
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await api("/api/profile", "PUT", {
        diet: form.get("diet"),
        allergens: [...form.getAll("allergens"), ...String(form.get("other")).split(",").map((s) => s.trim()).filter(Boolean)],
        city: form.get("city"), budget: Number(form.get("budget")), address: form.get("address"), address_label: form.get("address_label"), ...place,
      });
      window.location.assign(next);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <fieldset>
        <legend>What do you eat?</legend>
        <div className="chips">
          {DIETS.map(([id, label]) => (
            <label key={id}><input type="radio" name="diet" value={id} required defaultChecked={saved?.diet === id} /><span>{label}</span></label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Any allergies?</legend>
        <div className="chips">
          {ALLERGENS.map(([id, label]) => (
            <label key={id}><input type="checkbox" name="allergens" value={id} defaultChecked={saved?.allergens.includes(id)} /><span>{label}</span></label>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span>Other allergies</span>
        <input name="other" defaultValue={other} maxLength={120} placeholder="sesame, mustard" />
        <small>We have no data on these, so we will block every dish rather than guess.</small>
      </label>
      <div className="pair">
        <label className="field"><span>City</span><select name="city" defaultValue={saved?.city ?? "Bengaluru"}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field"><span>Usual budget (₹)</span><input name="budget" type="number" min={50} max={100000} required defaultValue={saved?.budget ?? 500} /></label>
      </div>
      <div className="pair">
        <label className="field"><span>Address</span><input name="address" required minLength={3} maxLength={200} autoComplete="street-address" defaultValue={saved?.address} /><small>Never sent to any AI</small></label>
        <label className="field"><span>Call it</span><input name="address_label" maxLength={20} pattern="[\p{L} ]*" placeholder="Home" defaultValue={saved?.address_label} /><small>Assistants see only this name</small></label>
      </div>
      <div>
        <button type="button" className="btn" onClick={locate}>Use my location for delivery times</button>
        <p className="muted" role="status">{placeNote || "Without it, times are measured from the city centre."}</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn main" disabled={busy}>Save profile</button>
    </form>
  );
}
