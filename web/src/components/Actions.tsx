import type { ReactNode, Ref } from "react";
import { cx } from "@/lib/format";

/**
 * Whose turn it is. The side that can act gets the glowing lime TurnButton; the other side
 * shows WaitRow. While a real transaction is in flight, pass `pending` and the button holds
 * the call name and the seconds elapsed until the chain answers.
 */
export function TurnButton({
  children,
  onClick,
  pending,
  disabled,
  press,
  signing,
  btnRef,
  describedBy,
}: {
  children: ReactNode;
  onClick?: () => void;
  pending?: { label: ReactNode; secs?: number } | null;
  disabled?: boolean;
  press?: boolean;
  signing?: boolean;
  btnRef?: Ref<HTMLButtonElement>;
  describedBy?: string;
}) {
  return (
    <button
      ref={btnRef}
      type="button"
      className={cx("turn", pending && "pending", press && "press", signing && "signing")}
      onClick={onClick}
      disabled={disabled || !!pending}
      aria-busy={pending ? true : undefined}
      aria-describedby={describedBy}
    >
      <span className="lbl">{pending ? pending.label : children}</span>
      {pending && pending.secs !== undefined ? <span className="secs">{pending.secs} s</span> : null}
      <span className="bar" aria-hidden="true" />
    </button>
  );
}

export function WaitRow({ children }: { children: ReactNode }) {
  return (
    <div className="wait">
      <i aria-hidden="true" />
      {children}
    </div>
  );
}

export function DoneRow({ children, href, download }: { children: ReactNode; href?: string; download?: string }) {
  if (href) {
    return (
      <a className="done" href={href} download={download}>
        {children}
      </a>
    );
  }
  return (
    <div className="done done--static">
      <i aria-hidden="true" />
      {children}
    </div>
  );
}

/** A secondary action inside a screen (request a revision, try a wrong key …). */
export function QuietButton({
  children,
  onClick,
  disabled,
  press,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  press?: boolean;
}) {
  return (
    <button type="button" className={cx("try", "try--quiet", press && "press")} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}
