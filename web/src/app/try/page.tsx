import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteNav } from "@/components/SiteNav";
import { TryBench } from "@/components/try/TryBench";

export const metadata: Metadata = {
  title: "Try both sides",
  description:
    "Play the client and the artist on one real commission. Every button is a mainnet transaction on Tari Ootle, signed by Frisket's demo wallets.",
};

export default function TryPage() {
  return (
    <>
      <SiteNav current="try" />
      <main id="main" className="wrap">
        <TryBench />
      </main>
      <SiteFooter />
    </>
  );
}
