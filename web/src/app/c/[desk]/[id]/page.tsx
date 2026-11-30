import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteNav } from "@/components/SiteNav";
import { OrderRoom, RoomSkeleton } from "@/components/app/OrderRoom";
import { DESK_RE } from "@/components/app/lib";

export const metadata: Metadata = {
  title: "Order room",
  description: "A Frisket commission on Tari Ootle mainnet: pay into escrow, review the sketch and preview, and open the final with the key the payment reveals.",
  robots: { index: false },
};

type Params = Promise<{ desk: string; id: string }>;

async function Room({ params }: { params: Params }) {
  const { desk, id } = await params;
  const n = Number(id);
  if (!DESK_RE.test(desk) || !Number.isInteger(n) || n < 0) {
    return (
      <header className="try-head fx-head">
        <div>
          <p className="fx-kicker">Order room</p>
          <h1 className="try-h">This order link is broken.</h1>
          <p className="try-sub">An order link looks like /c/component_…/0#s=… . Ask the artist to send it again.</p>
        </div>
      </header>
    );
  }
  return <OrderRoom desk={desk} id={n} />;
}

export default function OrderPage({ params }: { params: Params }) {
  return (
    <>
      <SiteNav />
      <main id="main" className="wrap fx-page">
        <Suspense fallback={<RoomSkeleton />}>
          <Room params={params} />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
