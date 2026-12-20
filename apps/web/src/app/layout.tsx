import type { Metadata } from "next";
import { Chivo_Mono } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const chivoMono = Chivo_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "800"],
  variable: "--font-chivo-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Tripbar: Stellar SEP-40 Oracle Circuit Breaker Console",
  description:
    "Live cross-source Stellar Reflector, Horizon SDEX, and USTRY telemetry alongside on-chain YieldBlox-pattern Testnet replay switchgear.",
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en" className={chivoMono.variable}>
      <body className="min-h-[100dvh] bg-paper text-ink">
        <a
          href="#main-content"
          className="visually-hidden focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-ink focus:text-paper focus:px-3 focus:py-2 focus:border-2 focus:border-accent"
        >
          Skip to operational console
        </a>
        {children}
      </body>
    </html>
  );
}
