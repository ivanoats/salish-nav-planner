"use client";

import Link from "next/link";
import { useContext, type ReactNode } from "react";
import { PlannerUrlContext } from "./planner-return";

/** Links to the planner with the reader's current trip. */
export function PlannerLink({ className, children }: Readonly<{ className?: string; children: ReactNode }>) {
  return <Link className={className} href={useContext(PlannerUrlContext)}>{children}</Link>;
}
