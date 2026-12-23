"use client";

import { css, cx } from "styled-system/css";
import { button } from "styled-system/recipes";

const buttonStyle = cx(button({ variant: "secondary" }), css({ gap: "2" }));

export function PrintButton() {
  return (
    <button
      type="button"
      data-print-button
      className={buttonStyle}
      onClick={() => window.print()}

    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={css({ width: "20px", height: "20px", flexShrink: 0 })}
      >
        <polyline points="6 9 6 2 18 2 18 9" />
        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <rect x="6" y="14" width="12" height="8" />
      </svg>
      Print / Save PDF
    </button>
  );
}
