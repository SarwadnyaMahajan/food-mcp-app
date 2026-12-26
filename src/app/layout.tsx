import type { Metadata, Viewport } from "next";
import { Baloo_2 } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Only the name and big headings use a web font. Chat text uses the phone's own, like other messaging apps.
const baloo = Baloo_2({ subsets: ["latin", "devanagari"], weight: ["700"], variable: "--font-baloo" });

export const metadata: Metadata = { title: "Twiggy Genie", description: "Say what you feel like eating. Genie finds dishes that are safe for you and orders only after you say yes.", appleWebApp: { capable: true, title: "Genie", statusBarStyle: "default" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#008069" }, { media: "(prefers-color-scheme: dark)", color: "#202c33" }] };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={baloo.variable}>
      <body>{children}</body>
    </html>
  );
}
