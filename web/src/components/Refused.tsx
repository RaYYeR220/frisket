import type { ReactNode } from "react";

/**
 * The refused row, written as a sentence. Use it wherever the chain (or the crypto) says no:
 * <Refused>The chain refused it: <q>key does not match the committed hash</q></Refused>
 */
export function Refused({ label = "Refused", children }: { label?: string; children: ReactNode }) {
  return (
    <span className="refused" role="status">
      <b>{label}</b>
      {children}
    </span>
  );
}
