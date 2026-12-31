import { createContext } from "react";

/**
 * Called with the planner's path and query whenever the trip changes it.
 * The site frame outlives the page, so it can send the reader back to the
 * latest trip however they reached About, including with Forward.
 */
export const PlannerReturnContext = createContext<(url: string) => void>(() => {});

/** The planner's latest path and query, for links back to the trip. */
export const PlannerUrlContext = createContext("/");
