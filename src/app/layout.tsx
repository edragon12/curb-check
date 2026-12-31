import type { Metadata, Viewport } from "next";
import { Fraunces, Outfit } from "next/font/google";
import { PwaRegister } from "@/components/pwa-register";
import "./globals.css";

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Curb Check · Austin and Seattle street parking",
  description:
    "Find street parking with public traffic cameras, curb data, and garage fallback in Austin and Seattle Beta.",
  applicationName: "Curb Check",
  appleWebApp: {
    capable: true,
    title: "Curb Check",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/logo.svg",
    apple: "/logo-512.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f4eee4",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <meta property="og:title" content="Curb Check" />
        <meta property="og:image" content="/og.jpg" />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </head>
      <body className={`${outfit.variable} ${fraunces.variable} antialiased`}>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
