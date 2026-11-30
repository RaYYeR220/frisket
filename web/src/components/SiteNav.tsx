import Link from "next/link";
import { ButtonLink } from "./ButtonLink";
import { rvDelay } from "./rv";

/**
 * The chassis nav. On the landing the section links are in-page anchors; elsewhere they
 * point back to the landing. `current` marks the active top-level page.
 */
export function SiteNav({ current }: { current?: "home" | "try" | "studio" }) {
  const base = current === "home" ? "" : "/";
  return (
    <header className="nav wrap">
      <Link className="brand rv" href="/" style={rvDelay("0s")}>
        Frisket
      </Link>
      <nav className="links rv" style={rvDelay(".05s")} aria-label="Primary">
        <a href={`${base}#how`}>How it works</a>
        <a href={`${base}#artists`}>For artists</a>
        <a href={`${base}#clients`}>For clients</a>
        <a href={`${base}#proof`}>Proof</a>
      </nav>
      <div className="nav-r rv" style={rvDelay(".1s")}>
        <Link className="tlink" href="/try" aria-current={current === "try" ? "page" : undefined}>
          Try both sides
        </Link>
        <ButtonLink href="/studio" prefetch={false} size="sm" aria-current={current === "studio" ? "page" : undefined}>
          Open your desk
        </ButtonLink>
      </div>
    </header>
  );
}
