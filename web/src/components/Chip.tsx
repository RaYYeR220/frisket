import type { ReactNode } from "react";
import { cx } from "@/lib/format";

/** Inline value chip for sentence UI. `mono` for real data only (amounts, hashes, epochs). */
export function Chip({ mono, title, children }: { mono?: boolean; title?: string; children: ReactNode }) {
  return (
    <span className={cx("chip", mono && "chip--m")} title={title}>
      {children}
    </span>
  );
}

/** Mono chip on the ultramarine ground (contract calls in landing copy). */
export function GroundChip({ children }: { children: ReactNode }) {
  return <span className="gchip">{children}</span>;
}
