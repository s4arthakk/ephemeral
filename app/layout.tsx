import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ephemeral — E2E-Encrypted Chat",
  description:
    "Ephemeral, end-to-end encrypted chat rooms. Nothing is ever stored.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
