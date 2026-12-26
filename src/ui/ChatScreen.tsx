"use client";

import dynamic from "next/dynamic";
import type { ChatProps } from "./Chat";

/** The chat is a separate download, so the welcome page does not carry it. */
export const ChatScreen = dynamic(() => Promise.all([import("./Chat"), import("./Smooth")]).then(([{ Chat }, { Smooth }]) => function Screen(props: ChatProps) {
  return <Smooth><Chat {...props} /></Smooth>;
}));
