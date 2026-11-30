import Link from "next/link";
import { GITHUB_URL, TEMPLATE_URL } from "@/lib/site";

export function SiteFooter() {
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <span>
          <span className="brand" style={{ fontSize: 17 }}>
            Frisket
          </span>{" "}
          · escrow for art commissions on Tari Ootle
        </span>
        <nav className="foot-links" aria-label="Footer">
          <Link href="/try">Try both sides</Link>
          <a href={TEMPLATE_URL} target="_blank" rel="noopener">
            Template on the explorer ↗
          </a>
          <a href={GITHUB_URL} target="_blank" rel="noopener">
            Source on GitHub ↗
          </a>
        </nav>
        <span>The lynx is an original drawing made for this demo.</span>
      </div>
    </footer>
  );
}
