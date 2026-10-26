import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sea Radar",
  description: "A minimal Next.js application.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
