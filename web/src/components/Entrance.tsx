"use client";

import { useEffect } from "react";

/**
 * One load entrance for every `.rv` element (stagger with style={{"--d": ".1s"}}),
 * plus the reveal failsafe: anything still hidden is shown after 3.5 s.
 */
export function Entrance() {
  useEffect(() => {
    const root = document.documentElement;
    let a = 0;
    let b = 0;
    a = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => root.classList.add("ready"));
    });
    const t = setTimeout(() => root.classList.add("rv-done"), 3500);
    return () => {
      cancelAnimationFrame(a);
      cancelAnimationFrame(b);
      clearTimeout(t);
    };
  }, []);
  return null;
}
