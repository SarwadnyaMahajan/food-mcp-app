"use client";

import dynamic from "next/dynamic";

/** The chat is a separate download, so the welcome page does not carry it. */
export const ChatScreen = dynamic(() => Promise.all([import("./Chat"), import("./Smooth")]).then(([{ Chat }, { Smooth }]) => function Screen({ name }: { name: string }) {
  return <Smooth><Chat name={name} /></Smooth>;
}));
