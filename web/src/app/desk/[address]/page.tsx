import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteNav } from "@/components/SiteNav";
import { DeskSkeleton, PublicDesk } from "@/components/app/PublicDesk";
import { DESK_RE } from "@/components/app/lib";

export const metadata: Metadata = {
  title: "Artist desk",
  description: "An artist's Frisket desk on Tari Ootle mainnet: commissions, escrow and a record the contract keeps itself.",
};

type Params = Promise<{ address: string }>;

async function Desk({ params }: { params: Params }) {
  const { address } = await params;
  if (!DESK_RE.test(address)) {
    return (
      <header className="try-head fx-head">
        <div>
          <p className="fx-kicker">Artist desk</p>
          <h1 className="try-h">That isn&apos;t a desk address.</h1>
          <p className="try-sub">A desk address is component_ followed by 64 hex characters.</p>
        </div>
      </header>
    );
  }
  return <PublicDesk address={address} />;
}

export default function DeskPage({ params }: { params: Params }) {
  return (
    <>
      <SiteNav />
      <main id="main" className="wrap fx-page">
        <Suspense fallback={<DeskSkeleton address="" />}>
          <Desk params={params} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
