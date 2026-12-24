import type { Metadata, Viewport } from "next";
import { Baloo_2, Mukta } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Both faces cover Latin and Devanagari, so Hindi and English sit together well.
const baloo = Baloo_2({ subsets: ["latin", "devanagari"], weight: ["700"], variable: "--font-baloo" });
const mukta = Mukta({ subsets: ["latin", "devanagari"], weight: ["400", "600", "700"], variable: "--font-mukta" });

export const metadata: Metadata = { title: "Twiggy Genie", description: "Say what you feel like eating. Genie finds dishes that are safe for you and orders only after you say yes." };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${baloo.variable} ${mukta.variable}`}>
      <body>{children}</body>
    </html>
  );
}
