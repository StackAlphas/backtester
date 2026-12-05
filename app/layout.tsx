import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stack Alpha Backtester — honest Solana strategy validation",
  description:
    "Survivorship-bias-free backtester: replays real scanner calls over Coingecko onchain history, including dead pools, with honest fees and slippage.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
