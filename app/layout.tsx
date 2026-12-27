import type { Metadata } from "next";
import { Archivo, Libre_Franklin } from "next/font/google";
import { TimezoneCookie } from "@/components/TimezoneCookie";
import "./globals.css";

const archivo = Archivo({
  variable: "--font-ui",
  subsets: ["latin"],
  weight: ["500", "600", "800"],
});

const libreFranklin = Libre_Franklin({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["800", "900"],
});

const SITE_DESCRIPTION =
  "Badgevity reads your Hevy history and casts it into medals, and lets you pin them back onto the workouts that earned them.";

export const metadata: Metadata = {
  metadataBase: new URL("https://badgevity.vercel.app"),
  title: "Badgevity, beat the lifter you were last season.",
  description: SITE_DESCRIPTION,
  // Images come from the opengraph-image / twitter-image file conventions
  // (app/opengraph-image.tsx) — do not set `images` here or they override.
  openGraph: {
    type: "website",
    siteName: "Badgevity",
    title: "Badgevity, beat the lifter you were last season.",
    description: SITE_DESCRIPTION,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "Badgevity, beat the lifter you were last season.",
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} ${libreFranklin.variable}`}>
      <body>
        <TimezoneCookie />
        {children}
      </body>
    </html>
  );
}
