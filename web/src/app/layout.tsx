import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, JetBrains_Mono } from "next/font/google";
import { Entrance } from "@/components/Entrance";
import { Ground } from "@/components/Ground";
import "./globals.css";

const display = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  axes: ["opsz", "wdth"],
  display: "swap",
});

const mono = JetBrains_Mono({
  variable: "--font-jbmono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

const SITE =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

const DESCRIPTION =
  "Escrow for art commissions on Tari Ootle. The client pays into the artist's desk; the final unmasks in the same transaction that pays the artist.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: {
    default: "Frisket · Paid on delivery. Delivered on payment.",
    template: "%s · Frisket",
  },
  description: DESCRIPTION,
  applicationName: "Frisket",
  openGraph: {
    type: "website",
    siteName: "Frisket",
    title: "Frisket · Paid on delivery. Delivered on payment.",
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: "Frisket · Paid on delivery. Delivered on payment.",
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: "#2b3cd6",
  colorScheme: "light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${mono.variable}`}>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <Ground />
        <Entrance />
        {children}
      </body>
    </html>
  );
}
