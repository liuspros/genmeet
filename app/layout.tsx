import type { Metadata, Viewport } from "next";
import { DM_Sans } from "next/font/google";
import "./globals.css";
import Nav from "@/components/Nav";
import Pwa from "@/components/Pwa";
import Splash from "@/components/Splash";
import LiveHost from "@/components/LiveHost";
import OfflineBanner from "@/components/OfflineBanner";
import { MetaProvider } from "@/lib/meta";

const font = DM_Sans({ subsets: ["latin"], weight: ["400", "500", "700"] });

export const metadata: Metadata = {
  metadataBase: new URL("https://thegenmeet.vercel.app"),
  title: "GenMeet – Class Groups, Schedules and Google Meet",
  description:
    "GenMeet keeps your class groups, schedules and Google Meet links in one place, so students can join class in one tap.",
  alternates: { canonical: "./" },
  manifest: "/manifest.webmanifest",
  icons: {
  icon: [
    { url: "/icon.svg", type: "image/svg+xml" },
    { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
  ],
  apple: "/icon-192.png",
},
};

export const viewport: Viewport = { themeColor: "#FFFFFF", width: "device-width", initialScale: 1, viewportFit: "cover", maximumScale: 1, userScalable: false };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en"><body className={font.className}><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "WebSite", name: "GenMeet", url: "https://thegenmeet.vercel.app/" }) }} /><MetaProvider>{children}<Nav /></MetaProvider><Pwa /><OfflineBanner /><Splash /><LiveHost /></body></html>
  );
}