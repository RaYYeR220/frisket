import type { CSSProperties } from "react";

/** Stagger for the load entrance: <div className="rv" style={rvDelay(".2s")}>. */
export const rvDelay = (d: string): CSSProperties => ({ "--d": d }) as CSSProperties;
