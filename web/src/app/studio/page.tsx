import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteNav } from "@/components/SiteNav";
import { Studio } from "@/components/app/Studio";

export const metadata: Metadata = {
  title: "Studio",
  description: "Open a Frisket desk on Tari Ootle mainnet, quote clients, and deliver encrypted finals against escrow, signed with your Sapient wallet.",
};

export default function StudioPage() {
  return (
    <>
      <SiteNav current="studio" />
      <main id="main" className="wrap fx-page">
        <Studio />
      </main>
      <SiteFooter />
    </>
  );
}
