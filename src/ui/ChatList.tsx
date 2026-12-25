"use client";

import Link from "next/link";
import { Avatar, NewChatIcon } from "./icons";
import { SignOut } from "./SignOut";
import { shortWhen } from "./time";

export type ChatSummary = { id: string; at: string; title: string; last: string };

/** Past chats, like the first screen of any messaging app. */
export function ChatList({ chats, current, busy, onOpen, onNew }: { chats: ChatSummary[]; current: string | null; busy: boolean; onOpen: (id: string) => void; onNew: () => void }) {
  return (
    <nav className="chats" aria-label="Your chats">
      <header className="bar"><Link className="brand" href="/">Twiggy Genie</Link></header>
      <button className="new" disabled={busy} onClick={onNew}><NewChatIcon /> New chat</button>
      {chats.length ? <ul>
        {chats.map((c) => (
          <li key={c.id}>
            <button disabled={busy} aria-current={c.id === current || undefined} onClick={() => onOpen(c.id)}>
              <Avatar size={44} />
              <b>{c.title}</b><time dateTime={c.at}>{shortWhen(c.at)}</time>
              <span>{c.last}</span>
            </button>
          </li>
        ))}
      </ul> : <p className="muted none">Your chats will show up here.</p>}
      <footer><Link href="/profile">Profile</Link><Link href="/attack-lab">Attack Lab</Link><SignOut /></footer>
    </nav>
  );
}
