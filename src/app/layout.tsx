import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteFrame } from "@/components/layout/site-frame";
import "./globals.css";

export const metadata: Metadata = {
  title: "Salish Sea Nav Planner",
  description:
    "Trip-planning aid for cruising Puget Sound and the Salish Sea — not for navigation.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body><SiteFrame>{children}</SiteFrame></body>
    </html>
  );
}
