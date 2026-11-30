import type { ReactNode, Ref } from "react";
import { cx } from "@/lib/format";

export type Side = "client" | "artist";

/**
 * One white screen of the two-screen object (radius 28). The header carries the role,
 * the order line and the state chip; `flash` blinks the chip lime when a transaction lands.
 */
export function Screen({
  side,
  role,
  order,
  state,
  tone = "live",
  flash,
  children,
  label,
  innerRef,
  className,
}: {
  side: Side;
  role: string;
  order?: ReactNode;
  state: string;
  tone?: "live" | "fin" | "idle";
  flash?: boolean;
  children: ReactNode;
  label?: string;
  innerRef?: Ref<HTMLElement>;
  className?: string;
}) {
  return (
    <article className={cx("panel", `panel--${side}`, className)} aria-label={label ?? role} ref={innerRef}>
      <div className="ph">
        <h2 className="role">
          {role}
          {order ? <span className="order">{order}</span> : null}
        </h2>
        <StateChip state={state} tone={tone} flash={flash} />
      </div>
      <div className="panel-body">{children}</div>
    </article>
  );
}

export function StateChip({ state, tone = "live", flash }: { state: string; tone?: "live" | "fin" | "idle"; flash?: boolean }) {
  return (
    <span className={cx("state", tone === "fin" && "fin", tone === "idle" && "idle", flash && "flash")}>
      <i aria-hidden="true" />
      <span>{state}</span>
    </span>
  );
}

/** A sentence that re-animates in when `swapKey` changes. */
export function Say({ swapKey, children, className }: { swapKey?: string | number; children: ReactNode; className?: string }) {
  return (
    <p className={cx("say", swapKey !== undefined && "swap", className)} key={swapKey}>
      {children}
    </p>
  );
}
