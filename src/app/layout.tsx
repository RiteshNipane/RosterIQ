import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RosterIQ | Rosters that prove their own coverage",
  description: "Plan, validate, and publish reliable monthly team rosters."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
