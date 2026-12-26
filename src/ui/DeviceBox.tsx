"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

type Device = { id: string; device: string; since: string; current: boolean };
const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Where the person is signed in, and a way out of all of it. */
export function DeviceBox() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [note, setNote] = useState("");
  const load = useCallback(() => api<{ sessions: Device[] }>("/api/sessions").then((d) => setDevices(d.sessions)), []);
  useEffect(() => { load().catch((err: Error) => setNote(err.message)); }, [load]);
  const end = (body: object, done: string) => api("/api/sessions", "DELETE", body).then(load).then(() => setNote(done)).catch((err: Error) => setNote(err.message));
  return (
    <section className="form" aria-label="Your devices">
      <h2>Where you are signed in</h2>
      <ul className="lines">
        {devices.map((d) => (
          <li key={d.id}>
            <span>{d.device}<br /><small className="muted">{d.current ? "This device" : `Since ${day.format(new Date(d.since))}`}</small></span>
            {!d.current && <button className="btn" aria-label={`Sign out ${d.device}`} onClick={() => end({ id: d.id }, "That device is signed out.")}>Sign out</button>}
          </li>
        ))}
      </ul>
      <p className="muted" role="status">{note || "Not you? Sign out everywhere else. This also turns off your assistant tokens."}</p>
      <div className="actions"><button className="btn" onClick={() => end({ others: true }, "Done. Only this device is signed in, and your assistant tokens are off.")}>Sign out everywhere else</button></div>
    </section>
  );
}
