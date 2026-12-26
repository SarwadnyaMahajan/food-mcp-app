import type { ReactNode } from "react";

const Line = ({ children, size = 24 }: { children: ReactNode; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

export const MicIcon = ({ size }: { size?: number }) => <Line size={size}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></Line>;
export const SendIcon = () => <Line><path d="M4 12 3 4l18 8-18 8 1-8Zm0 0h8" /></Line>;
export const BackIcon = () => <Line><path d="M19 12H5m6-6-6 6 6 6" /></Line>;
export const BinIcon = ({ size }: { size?: number }) => <Line size={size}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></Line>;
export const HelpIcon = () => <Line><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14a2 2 0 0 1 2-2h1v7H6a2 2 0 0 1-2-2v-3Zm16 0a2 2 0 0 0-2-2h-1v7h1a2 2 0 0 0 2-2v-3Zm0 3c0 3-2.500 4-6 4" /></Line>;
export const BagIcon = () => <Line><path d="M5 8h14l1 12H4L5 8Zm3 0a4 4 0 0 1 8 0" /></Line>;
export const FullIcon = ({ on }: { on: boolean }) => <Line><path d={on ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"} /></Line>;
export const NewChatIcon = () => <Line><path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 20l1.7-4.6A7.5 7.5 0 1 1 20 11.5ZM12.5 8.5v6M9.5 11.5h6" /></Line>;

/** Genie's picture: our own mark, not anyone else's. */
export const Avatar = ({ size = 40 }: { size?: number }) => (
  <svg className="avatar" viewBox="0 0 32 32" width={size} height={size} aria-hidden>
    <circle cx="16" cy="16" r="16" fill="#17603a" /><path d="M9.5 23C11 16 15 12 23 9c0 7-3.5 12-10 12" fill="#f0a90b" /><path d="M9.5 24c1.5-5 4.5-8 9-10.5" stroke="#fff" strokeWidth="1.7" fill="none" strokeLinecap="round" />
  </svg>
);

/** One tick: on its way. Two: received. Two in blue: answered. */
export function Ticks({ state }: { state: "sending" | "sent" | "read" }) {
  return (
    <svg className={`ticks ${state}`} viewBox="0 0 18 12" width="18" height="12" role="img" aria-label={{ sending: "Sending", sent: "Received", read: "Read" }[state]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="m1.5 6.5 3.2 3.3L11 2.5" />{state !== "sending" && <path d="m8 9 .8.8L15.5 2.5" />}
    </svg>
  );
}
