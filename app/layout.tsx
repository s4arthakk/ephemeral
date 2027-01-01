import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next, Bagel_Fat_One } from "next/font/google";
import "./globals.css";

// Downloaded at build time and served from our own domain, so opening a chat
// makes no request to Google.
const display = Bagel_Fat_One({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-display",
});
const text = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-text",
  adjustFontFallback: false, // Next has no metrics for this font
});

export const metadata: Metadata = {
  title: "Ephemeral: a chat room that wipes clean",
  description:
    "Private, end-to-end encrypted chat rooms that disappear from everyone's screen when they end.",
};

export const viewport: Viewport = { themeColor: "#f3f1f8" };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>{children}</body>
    </html>
  );
}
