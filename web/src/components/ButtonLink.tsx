import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cx } from "@/lib/format";

type Variant = "light" | "ghost" | "lime";

/** The on-ground button (radius 14). `arrow` adds the travelling → used on primary CTAs. */
export function ButtonLink({
  href,
  variant = "light",
  size,
  arrow,
  className,
  children,
  ...rest
}: {
  href: string;
  variant?: Variant;
  size?: "sm";
  arrow?: boolean;
  className?: string;
  children: ReactNode;
} & Omit<ComponentProps<typeof Link>, "href" | "className" | "children">) {
  return (
    <Link href={href} className={cx("btn", `btn--${variant}`, size === "sm" && "btn--sm", className)} {...rest}>
      {children}
      {arrow ? (
        <span className="arr" aria-hidden="true">
          →
        </span>
      ) : null}
    </Link>
  );
}
