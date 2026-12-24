import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Twiggy Genie", description: "Order food safely by chat, voice or any MCP assistant." };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
