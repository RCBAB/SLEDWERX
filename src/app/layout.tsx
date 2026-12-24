import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Geist, Geist_Mono } from "next/font/google";
import { GarageModeRoot } from "@/components/keyboard/garage-mode";
import { siteUrl } from "@/lib/site";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const display = Barlow_Condensed({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["600", "800"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  // Absolute URLs in metadata (canonical, Open Graph) use mysledwerx.com in
  // production and the deployment's own address in previews and locally.
  metadataBase: siteUrl(),
  title: {
    default: "SledWerx",
    template: "%s | SledWerx",
  },
  description: "Your Snowmobile Garage.",
  applicationName: "SledWerx",
  icons: {
    icon: "/icons/icon.svg",
    apple: "/icons/icon.svg",
  },
  openGraph: {
    type: "website",
    siteName: "SledWerx",
    title: "SledWerx",
    description: "Your Snowmobile Garage.",
  },
  appleWebApp: {
    capable: true,
    title: "SledWerx",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0d10",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${display.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground">
        {children}
        {/* Garage Mode (this device only): the on-screen keyboard for every page. */}
        <GarageModeRoot />
      </body>
    </html>
  );
}
