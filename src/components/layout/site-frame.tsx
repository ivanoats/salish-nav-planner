"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { PlannerReturnContext, PlannerUrlContext } from "./planner-return";

export function SiteFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const planner = path === "/";
  // The planner updates its share URL in place. Keep that URL in the shared
  // layout when visiting About, without putting trip details on the About URL.
  const [returnUrl, setReturnUrl] = useState("/");
  const name = "Salish Sea Nav Planner";
  const mark = (
    <svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" fill="currentColor">
      <path d="M17 2v21H3L17 2Z" />
      <path d="M20 7c6 5 9 10 11 16H20ZM2 26h32l-5 5H8Z" />
    </svg>
  );

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className={path === "/about" ? "masthead over-hero" : "masthead"}>
        <div className="site-bar">
          <div className="brand">
            {planner ? <>{mark}<h1>{name}</h1></> : <Link href={returnUrl}>{mark}<span>{name}</span></Link>}
          </div>
          <nav aria-label="Main">
            {planner ? <span aria-current="page">Planner</span> : <Link href={returnUrl}>Planner</Link>}
            {planner ? <Link href="/about">About</Link> : <span aria-current="page">About</span>}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <PlannerReturnContext value={setReturnUrl}>
          <PlannerUrlContext value={returnUrl}>{children}</PlannerUrlContext>
        </PlannerReturnContext>
      </main>
      <footer className="site-bar">
        <p><strong>Not for navigation.</strong> <span>Trip-planning aid, sourced from nwcruising.net distance tables.</span></p>
        <Link href="/about#chs-notice">Contains CHS data</Link>
        <Link href="/about#sources" data-print-hide>
          Data sources
        </Link>
      </footer>
    </>
  );
}
